//! Replay the decoded frames exported by bench/cell-fidelity.mjs.
use mcp_apps_render::{compose_frame, Image, Memory, Options, Painter, Session, TextLine};
use std::{env, fs, hint::black_box, path::PathBuf, time::Instant};

fn main() {
    let root = PathBuf::from(env::args_os().nth(1).expect("expected fixture directory"));
    for name in ["heatmap selection", "dense animation", "dense sextants", "dense Raster"] {
        let dir = root.join(name);
        let opts: Options = serde_json::from_slice(&fs::read(dir.join("options.json")).unwrap()).unwrap();
        let width = opts.cols * opts.cell_width;
        let height = opts.rows * opts.cell_height;
        let mut frames = Vec::new();
        for i in 0..8 {
            let data = fs::read(dir.join(format!("{i}.rgba"))).unwrap();
            assert_eq!(data.len(), width * height * 4);
            let texts: Vec<TextLine> = serde_json::from_slice(&fs::read(dir.join(format!("{i}.json"))).unwrap()).unwrap();
            frames.push((Image { width, height, data }, texts));
        }
        let mut memory = Memory::default();
        let mut painter = Painter::default();
        let mut session = Session::default();
        let mut times = Vec::new();
        for i in 0..104 {
            let (image, texts) = &frames[i % frames.len()];
            let start = Instant::now();
            black_box(compose_frame(image, texts, &opts, Some(&mut memory), Some(&mut painter), &mut session));
            if i >= 24 { times.push(start.elapsed().as_secs_f64() * 1000.0); }
        }
        times.sort_by(f64::total_cmp);
        println!("{name} fit ms/frame · median {:.2} · p95 {:.2}", times[40], times[75]);
    }
}
