use std::collections::BTreeMap;

mod segment;
use segment::{decode_segment, Danmaku, SegmentError};
#[cfg(all(
    any(target_os = "macos", windows),
    any(not(debug_assertions), feature = "chrome-video-probe")
))]
pub mod probe;

const MAX_DUE: usize = 96;
const SAMPLE_TIMEOUT_MS: u64 = 1500;
const JUMP_TOLERANCE_MS: f64 = 250.0;

#[derive(Clone, Copy)]
struct Part {
    aid: u64,
    cid: u64,
    segment_ms: u64,
    segment_count: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Ticket {
    epoch: u64,
    aid: u64,
    cid: u64,
    index: u32,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    Playing,
    Paused,
    Buffering,
    Seeking,
    Ended,
}

#[derive(Clone, Copy)]
struct Sample {
    position_ms: u64,
    wall_ms: u64,
    rate: f64,
    state: State,
}

enum Segment {
    Pending(Ticket),
    Ready(Vec<Danmaku>),
    Failed,
}

#[derive(Default)]
struct Timeline {
    media: u64,
    epoch: u64,
    part: Option<Part>,
    last: Option<Sample>,
    allow_zero: bool,
    segments: BTreeMap<u32, Segment>,
}

impl Timeline {
    #[cfg(all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    ))]
    fn suspend(&mut self) {
        if self.last.is_some() {
            self.reset_playback();
        }
    }

    #[cfg(all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    ))]
    fn is_pending(&self, ticket: Ticket) -> bool {
        matches!(self.segments.get(&ticket.index), Some(Segment::Pending(pending)) if *pending == ticket)
    }

    #[cfg(all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    ))]
    fn fail(&mut self, ticket: Ticket) {
        if self.is_pending(ticket) {
            self.segments.insert(ticket.index, Segment::Failed);
        }
    }

    fn reset_media(&mut self) -> u64 {
        self.media += 1;
        self.part = None;
        self.reset_playback();
        self.allow_zero = true;
        self.media
    }

    fn reset_playback(&mut self) {
        self.epoch += 1;
        self.last = None;
        self.allow_zero = false;
        self.segments.clear();
    }

    fn confirm(&mut self, media: u64, part: Part, observed_cid: Option<u64>, ready: bool) -> bool {
        if media == 0
            || media != self.media
            || self.part.is_some()
            || !ready
            || observed_cid != Some(part.cid)
            || part.aid == 0
            || part.cid == 0
            || part.segment_ms == 0
            || part.segment_count == 0
            || part
                .segment_ms
                .checked_mul(u64::from(part.segment_count))
                .is_none()
        {
            return false;
        }
        self.part = Some(part);
        true
    }

    fn observe(&mut self, media: u64, sample: Sample) -> Vec<Danmaku> {
        let Some(part) = self.part.filter(|_| media == self.media) else {
            return vec![];
        };
        let previous = self.last;
        if previous.is_some_and(|last| sample.wall_ms < last.wall_ms) {
            return vec![];
        }
        if matches!(sample.state, State::Seeking | State::Ended) {
            self.reset_playback();
            return vec![];
        }
        if !(0.0..=16.0).contains(&sample.rate)
            || sample.rate == 0.0
            || sample.position_ms > part.segment_ms * u64::from(part.segment_count)
        {
            return vec![];
        }

        let mut range = None;
        if let Some(last) = previous {
            let elapsed = sample.wall_ms - last.wall_ms;
            let delta = sample.position_ms.checked_sub(last.position_ms);
            let continuous = sample.state == State::Playing && last.state == State::Playing;
            let jumped = delta.is_none()
                || (continuous
                    && elapsed <= SAMPLE_TIMEOUT_MS
                    && delta.is_some_and(|delta| {
                        delta as f64
                            > elapsed as f64 * sample.rate.max(last.rate) + JUMP_TOLERANCE_MS
                    }));
            if jumped {
                self.reset_playback();
            } else if continuous
                && (1..=SAMPLE_TIMEOUT_MS).contains(&elapsed)
                && delta.is_some_and(|delta| delta > 0)
            {
                range = Some((last.position_ms, sample.position_ms, self.allow_zero));
            }
            if jumped || !continuous || elapsed > SAMPLE_TIMEOUT_MS || range.is_some() {
                self.allow_zero = false;
            }
        } else if sample.position_ms != 0 || sample.state != State::Playing {
            self.allow_zero = false;
        }
        self.last = Some(sample);

        let first = segment_at(part, sample.position_ms);
        let next = first.saturating_add(1).min(part.segment_count);
        let due = range.map_or_else(Vec::new, |(from, to, include_zero)| {
            self.due(from, to, include_zero)
        });
        self.segments
            .retain(|index, _| (first..=next).contains(index));
        due
    }

    fn due(&self, from: u64, to: u64, include_zero: bool) -> Vec<Danmaku> {
        self.segments
            .values()
            .filter_map(|segment| match segment {
                Segment::Ready(items) => {
                    let offset = if include_zero {
                        0
                    } else {
                        items.partition_point(|item| item.position_ms <= from)
                    };
                    Some(
                        items[offset..]
                            .iter()
                            .take_while(move |item| item.position_ms <= to),
                    )
                }
                _ => None,
            })
            .flatten()
            .take(MAX_DUE)
            .cloned()
            .collect()
    }

    fn requests(&mut self) -> Vec<Ticket> {
        let Some((part, sample)) = self.part.zip(self.last) else {
            return vec![];
        };
        let first = segment_at(part, sample.position_ms);
        let next = first.saturating_add(1).min(part.segment_count);
        self.segments
            .retain(|index, _| (first..=next).contains(index));
        let mut tickets = Vec::new();
        for index in first..=next {
            self.segments.entry(index).or_insert_with(|| {
                let ticket = Ticket {
                    epoch: self.epoch,
                    aid: part.aid,
                    cid: part.cid,
                    index,
                };
                tickets.push(ticket);
                Segment::Pending(ticket)
            });
        }
        tickets
    }

    fn complete(
        &mut self,
        ticket: Ticket,
        status: u16,
        body: &[u8],
    ) -> Option<Result<(), SegmentError>> {
        let (part, last) = self.part.zip(self.last)?;
        let first = segment_at(part, last.position_ms);
        if ticket.index < first || ticket.index > first.saturating_add(1) {
            return None;
        }
        let entry = self.segments.get_mut(&ticket.index)?;
        if !matches!(entry, Segment::Pending(pending) if *pending == ticket) {
            return None;
        }
        let body = if status == 200 {
            decode_segment(body)
        } else {
            Err(SegmentError::Http(status))
        };
        match body {
            Ok(mut items) => {
                let start = u64::from(ticket.index - 1) * part.segment_ms;
                let end = start + part.segment_ms;
                items.retain(|item| (start..end).contains(&item.position_ms));
                items.sort_by_key(|item| item.position_ms);
                *entry = Segment::Ready(items);
                Some(Ok(()))
            }
            Err(error) => {
                *entry = Segment::Failed;
                Some(Err(error))
            }
        }
    }
}

fn segment_at(part: Part, position_ms: u64) -> u32 {
    let offset = (position_ms / part.segment_ms).min(u64::from(part.segment_count - 1));
    offset as u32 + 1
}

#[cfg(test)]
mod tests;
