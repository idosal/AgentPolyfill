//! One view per process. Each request is two big-endian u32 lengths followed
//! by UTF-8 layout JSON and the original PNG. Each reply is one JSON line.
use mcp_apps_render::{Image, Memory, Options, Painter, Run, Session, TextLine, compose_frame};
use serde::{Deserialize, Serialize};
use std::io::{self, BufRead, BufWriter, Read, Write};

#[derive(Deserialize)]
struct RowPatch { version: u64, base: Option<u64> }

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    #[serde(flatten)]
    options: Options,
    texts: Vec<TextLine>,
    top: f64,
    row_patch: RowPatch,
}

#[derive(Serialize)]
#[serde(untagged)]
enum Rows<'a> {
    Full { cols: usize, rows: usize, lines: &'a [Vec<Run>] },
    Patch { cols: usize, rows: usize, base: u64, changes: Vec<(usize, &'a Vec<Run>)> },
}

#[derive(Default)]
struct Worker {
    memory: Memory,
    painter: Painter,
    session: Session,
    top: Option<f64>,
    base: Option<(u64, usize, Vec<Vec<Run>>)>,
}

impl Worker {
    fn paint(&mut self, mut req: Request, png: &[u8], out: &mut impl Write) -> io::Result<()> {
        let opts = &mut req.options;
        if !(1..=240).contains(&opts.cols) || !(1..=80).contains(&opts.rows)
            || !(1..=64).contains(&opts.cell_width) || !(1..=64).contains(&opts.cell_height) {
            return Err(io::Error::other("invalid cell grid"));
        }
        let width = opts.cols * opts.cell_width;
        let height = opts.rows * opts.cell_height;
        // The screenshot can be clipped. Check its dimensions before expanding it.
        let dims = png.get(16..24).ok_or_else(|| io::Error::other("missing PNG header"))?;
        let w = u32::from_be_bytes(dims[0..4].try_into().unwrap()) as usize;
        let h = u32::from_be_bytes(dims[4..8].try_into().unwrap()) as usize;
        if w == 0 || h == 0 || w > width + 1 || h > height + 1 {
            return Err(io::Error::other("PNG dimensions exceed the requested grid"));
        }
        let decoded = mcp_apps_pictures::decode_png(png).map_err(io::Error::other)?;
        let image = Image { width: decoded.width, height: decoded.height, data: decoded.data };
        if self.top != Some(req.top) {
            self.memory = Memory::default();
            self.top = Some(req.top);
        }
        opts.lines = true;
        opts.raster = false;
        let lines = compose_frame(&image, &req.texts, opts, Some(&mut self.memory), Some(&mut self.painter),
                                  &mut self.session).lines.unwrap();
        let cols = opts.cols;
        let rows = lines.len();
        let mut reply = Rows::Full { cols, rows, lines: &lines };
        if let Some((version, old_cols, old)) = &self.base {
            if Some(*version) == req.row_patch.base && *old_cols == cols && old.len() == rows {
                let mut changes = Vec::new();
                let mut saved = 0;
                for (i, (previous, row)) in old.iter().zip(&lines).enumerate() {
                    if previous != row {
                        changes.push((i, row));
                    } else {
                        for (text, fg, bg, _) in row {
                            saved += 10 + text.len() + fg.len() + bg.len();
                        }
                    }
                }
                if saved > 48 + changes.len() * 12 {
                    reply = Rows::Patch { cols, rows, base: *version, changes };
                }
            }
        }
        serde_json::to_writer(&mut *out, &reply)?;
        out.write_all(b"\n")?;
        out.flush()?;
        self.base = Some((req.row_patch.version, cols, lines));
        Ok(())
    }
}

fn main() -> io::Result<()> {
    let mut input = io::stdin().lock();
    let mut output = BufWriter::new(io::stdout().lock());
    let mut worker = Worker::default();
    while !input.fill_buf()?.is_empty() {
        let mut sizes = [0u8; 8];
        input.read_exact(&mut sizes)?;
        let json_len = u32::from_be_bytes(sizes[0..4].try_into().unwrap()) as usize;
        let png_len = u32::from_be_bytes(sizes[4..8].try_into().unwrap()) as usize;
        if json_len > 8 << 20 || png_len > 32 << 20 {
            return Err(io::Error::other("frame exceeds worker limits"));
        }
        let mut json = vec![0; json_len];
        let mut png = vec![0; png_len];
        input.read_exact(&mut json)?;
        input.read_exact(&mut png)?;
        worker.paint(serde_json::from_slice(&json)?, &png, &mut output)?;
    }
    Ok(())
}
