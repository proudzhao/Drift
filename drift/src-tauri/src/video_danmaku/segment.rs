pub(super) const MAX_SEGMENT_BYTES: usize = 2 * 1024 * 1024;
const MAX_ELEMS: usize = 20_000;
const MAX_TEXT_BYTES: usize = 512;

#[derive(Debug, PartialEq, Eq)]
pub(super) enum SegmentError {
    Http(u16),
    TooLarge,
    Malformed,
}

#[derive(Clone, Debug, PartialEq, Eq)]
#[cfg_attr(
    all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    ),
    derive(serde::Serialize),
    serde(rename_all = "camelCase")
)]
pub struct Danmaku {
    pub mode: u8,
    pub position_ms: u64,
    pub text: String,
}

#[cfg(all(
    any(target_os = "macos", windows),
    any(not(debug_assertions), feature = "chrome-video-probe")
))]
pub(super) fn segment_layout(mut bytes: &[u8]) -> Result<(u64, u32), SegmentError> {
    let mut layout = None;
    while !bytes.is_empty() {
        match key(&mut bytes)? {
            (4, 2) if layout.is_none() => {
                let mut config = length_delimited(&mut bytes)?;
                let (mut size, mut count) = (None, None);
                while !config.is_empty() {
                    match key(&mut config)? {
                        (1, 0) if size.is_none() => size = Some(varint(&mut config)?),
                        (2, 0) if count.is_none() => count = Some(varint(&mut config)?),
                        (1 | 2, _) => return Err(SegmentError::Malformed),
                        (_, wire) => skip(&mut config, wire)?,
                    }
                }
                let (Some(size), Some(count)) = (size, count) else {
                    return Err(SegmentError::Malformed);
                };
                if !(1..=3_600_000).contains(&size) || !(1..=10_000).contains(&count) {
                    return Err(SegmentError::Malformed);
                }
                layout = Some((size, count as u32));
            }
            (4, _) => return Err(SegmentError::Malformed),
            (_, wire) => skip(&mut bytes, wire)?,
        }
    }
    layout.ok_or(SegmentError::Malformed)
}

pub(super) fn decode_segment(mut bytes: &[u8]) -> Result<Vec<Danmaku>, SegmentError> {
    if bytes.len() > MAX_SEGMENT_BYTES {
        return Err(SegmentError::TooLarge);
    }
    let mut items = Vec::new();
    let mut count = 0;
    while !bytes.is_empty() {
        match key(&mut bytes)? {
            (1, 2) => {
                count += 1;
                if count > MAX_ELEMS {
                    return Err(SegmentError::TooLarge);
                }
                if let Some(item) = decode_entry(length_delimited(&mut bytes)?)? {
                    items.push(item);
                }
            }
            (1, _) => return Err(SegmentError::Malformed),
            (_, wire) => skip(&mut bytes, wire)?,
        }
    }
    Ok(items)
}

fn decode_entry(mut bytes: &[u8]) -> Result<Option<Danmaku>, SegmentError> {
    let mut position_ms = 0;
    let mut mode = 0;
    let mut content = None;
    while !bytes.is_empty() {
        match key(&mut bytes)? {
            (2, 0) => position_ms = varint(&mut bytes)?,
            (3, 0) => mode = varint(&mut bytes)?,
            (7, 2) => content = Some(length_delimited(&mut bytes)?),
            (2 | 3 | 7, _) => return Err(SegmentError::Malformed),
            (_, wire) => skip(&mut bytes, wire)?,
        }
    }
    let text = content
        .filter(|text| !text.is_empty() && text.len() <= MAX_TEXT_BYTES)
        .and_then(|text| std::str::from_utf8(text).ok())
        .filter(|text| !text.trim().is_empty());
    Ok(text
        .filter(|_| matches!(mode, 1..=6) && position_ms <= i32::MAX as u64)
        .map(|text| Danmaku {
            mode: mode as u8,
            position_ms,
            text: text.into(),
        }))
}

fn key(bytes: &mut &[u8]) -> Result<(u64, u64), SegmentError> {
    let raw = varint(bytes)?;
    let field = raw >> 3;
    if !(1..=(1 << 29) - 1).contains(&field) {
        return Err(SegmentError::Malformed);
    }
    Ok((field, raw & 7))
}

fn varint(bytes: &mut &[u8]) -> Result<u64, SegmentError> {
    let mut result = 0;
    for shift in (0..=63).step_by(7) {
        let value = take(bytes, 1)?[0];
        if shift == 63 && value > 1 {
            return Err(SegmentError::Malformed);
        }
        result |= u64::from(value & 127) << shift;
        if value < 128 {
            return Ok(result);
        }
    }
    Err(SegmentError::Malformed)
}

fn take<'a>(bytes: &mut &'a [u8], len: usize) -> Result<&'a [u8], SegmentError> {
    let (value, rest) = bytes.split_at_checked(len).ok_or(SegmentError::Malformed)?;
    *bytes = rest;
    Ok(value)
}

fn length_delimited<'a>(bytes: &mut &'a [u8]) -> Result<&'a [u8], SegmentError> {
    let len = usize::try_from(varint(bytes)?).map_err(|_| SegmentError::Malformed)?;
    take(bytes, len)
}

fn skip(bytes: &mut &[u8], wire: u64) -> Result<(), SegmentError> {
    match wire {
        0 => {
            varint(bytes)?;
        }
        1 => {
            take(bytes, 8)?;
        }
        2 => {
            length_delimited(bytes)?;
        }
        5 => {
            take(bytes, 4)?;
        }
        _ => return Err(SegmentError::Malformed),
    }
    Ok(())
}
