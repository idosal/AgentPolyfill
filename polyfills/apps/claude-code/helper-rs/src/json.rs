//! JSON as JavaScript writes it. A JavaScript string cut through an emoji
//! keeps half of it, which JSON.stringify and Chrome write as an escape of its
//! own (`\ud83c`); serde_json refuses the whole message over one.

use serde_json::Value;

/// `bytes` parsed, half an emoji read as U+FFFD, as a browser draws it.
pub fn parse(bytes: &[u8]) -> serde_json::Result<Value> {
    serde_json::from_slice(bytes).or_else(|error| match whole(bytes) {
        Some(mended) => serde_json::from_slice(&mended),
        None => Err(error),
    })
}

/// `bytes` with every surrogate escape that has no partner made `\ufffd`, or
/// None when there is none.
pub fn whole(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut kept = 0;
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] != b'\\' { at += 1; continue; }
        match escaped(bytes, at) {
            Some(0xD800..=0xDBFF) if matches!(escaped(bytes, at + 6), Some(0xDC00..=0xDFFF)) => at += 12,
            Some(0xD800..=0xDFFF) => {
                out.extend_from_slice(&bytes[kept..at]);
                out.extend_from_slice(b"\\ufffd");
                at += 6;
                kept = at;
            }
            Some(_) => at += 6,
            // Any other escape is two bytes: `\\` takes its second backslash along.
            None => at += 2,
        }
    }
    if kept == 0 { return None; }
    out.extend_from_slice(&bytes[kept..]);
    Some(out)
}

/// The code unit a `\uXXXX` at `at` writes.
fn escaped(bytes: &[u8], at: usize) -> Option<u32> {
    let hex = bytes.get(at..at + 6)?.strip_prefix(b"\\u")?;
    hex.iter().try_fold(0, |unit, digit| Some(unit << 4 | char::from(*digit).to_digit(16)?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn half_an_emoji_is_read_as_the_replacement_character() {
        for (text, read) in [
            (r#"{"a":"party \ud83c"}"#, json!({"a":"party \u{fffd}"})),
            (r#"{"a":"\udf89 party","b":1}"#, json!({"a":"\u{fffd} party","b":1})),
            // A pair stays one, whatever stands beside it.
            (r#"["\ud83c\ud83c\udf89\udf89"]"#, json!(["\u{fffd}\u{1f389}\u{fffd}"])),
            (r#"["\uD83C\uDF89", "\uDEAD"]"#, json!(["\u{1f389}", "\u{fffd}"])),
            // Text that spells an escape out isn't one.
            (r#"["\\ud83c", "\ud83c"]"#, json!(["\\ud83c", "\u{fffd}"])),
            (r#"["\\\ud83c", "\ud83cx", "\ud83c\n", "\ud83c\u0041"]"#, json!(["\\\u{fffd}", "\u{fffd}x", "\u{fffd}\n", "\u{fffd}A"])),
        ] {
            assert_eq!(parse(text.as_bytes()).unwrap(), read, "{text}");
        }
    }

    #[test]
    fn other_json_is_read_as_before_and_a_broken_one_refused() {
        for text in [r#"{"a":"\u0041\\u\"\/","b":[null,1.5,true]}"#, r#""\\ud83c""#, r#""é 日本 🎉""#] {
            assert_eq!(whole(text.as_bytes()), None);
            assert_eq!(parse(text.as_bytes()).unwrap(), serde_json::from_str::<Value>(text).unwrap());
        }
        for text in ["", "{", r#"{"a":"\ud83c"#, r#""\ud8"#, r#""\ud83c\"#, "\"\\ud83c\"}", r#""\u12"#, "\\"] {
            assert!(parse(text.as_bytes()).is_err(), "{text}");
        }
    }
}
