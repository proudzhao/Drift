use super::segment::MAX_SEGMENT_BYTES;
use super::*;

const PART1: Part = Part {
    aid: 77,
    cid: 101,
    segment_ms: 1000,
    segment_count: 3,
};
const PART2: Part = Part { cid: 202, ..PART1 };

fn start() -> (Timeline, u64) {
    let mut timeline = Timeline::default();
    let media = timeline.reset_media();
    assert!(timeline.confirm(media, PART1, Some(PART1.cid), true));
    (timeline, media)
}

fn sample(position_ms: u64, wall_ms: u64, rate: f64, state: State) -> Sample {
    Sample {
        position_ms,
        wall_ms,
        rate,
        state,
    }
}

fn entry(position: u64, text: &str) -> Vec<u8> {
    assert!(position < 16384);
    let mut bytes = Vec::new();
    if position != 0 {
        bytes.push(0x10);
        if position >= 128 {
            bytes.push(((position & 127) as u8) | 128);
        }
        bytes.push(if position >= 128 {
            (position >> 7) as u8
        } else {
            position as u8
        });
    }
    bytes.extend([0x18, 1, 0x3a, text.len() as u8]);
    bytes.extend(text.as_bytes());
    let mut segment = vec![0x0a, bytes.len() as u8];
    segment.extend(bytes);
    segment
}

fn accept(timeline: &mut Timeline, ticket: Ticket, body: &[u8]) {
    assert_eq!(timeline.complete(ticket, 200, body), Some(Ok(())));
}

#[test]
fn ambiguous_and_delayed_identity_cannot_start_loading() {
    let mut timeline = Timeline::default();
    let first = timeline.reset_media();
    assert!(!timeline.confirm(first, PART1, None, true));
    assert!(!timeline.confirm(first, PART1, Some(PART2.cid), true));
    assert!(!timeline.confirm(first, PART2, Some(PART2.cid), false));
    assert!(timeline
        .observe(first, sample(0, 0, 1.0, State::Playing))
        .is_empty());
    assert!(timeline.requests().is_empty());
    let second = timeline.reset_media();
    let third = timeline.reset_media();
    assert!(!timeline.confirm(first, PART1, Some(PART1.cid), true));
    assert!(!timeline.confirm(second, PART2, Some(PART2.cid), true));
    assert!(timeline.confirm(third, PART1, Some(PART1.cid), true));
    assert!(!timeline.confirm(third, PART2, Some(PART2.cid), true));
    assert!(timeline.requests().is_empty());
}

#[test]
fn rapid_part_round_trip_rejects_old_responses_even_for_same_cid() {
    let (mut timeline, first) = start();
    timeline.observe(first, sample(0, 0, 1.0, State::Playing));
    let from_p1 = timeline.requests()[0];
    let second = timeline.reset_media();
    assert!(timeline.confirm(second, PART2, Some(PART2.cid), true));
    timeline.observe(second, sample(0, 0, 1.0, State::Playing));
    let from_p2 = timeline.requests()[0];
    let third = timeline.reset_media();
    assert!(timeline.confirm(third, PART1, Some(PART1.cid), true));
    timeline.observe(third, sample(0, 0, 1.0, State::Playing));
    let current = timeline.requests()[0];
    assert_eq!(
        timeline.complete(from_p1, 200, &entry(100, "stale P1")),
        None
    );
    assert_eq!(
        timeline.complete(from_p2, 200, &entry(100, "stale P2")),
        None
    );
    accept(&mut timeline, current, &entry(100, "new P1"));
    assert!(timeline
        .observe(first, sample(100, 100, 1.0, State::Playing))
        .is_empty());
    let due = timeline.observe(third, sample(100, 100, 1.0, State::Playing));
    assert_eq!(
        due.iter()
            .map(|item| item.text.as_str())
            .collect::<Vec<_>>(),
        ["new P1"]
    );
}

#[test]
fn loading_is_deduplicated_and_bounded_across_segment_boundary() {
    let (mut timeline, media) = start();
    timeline.observe(media, sample(900, 0, 1.0, State::Playing));
    let tickets = timeline.requests();
    assert_eq!(
        tickets
            .iter()
            .map(|ticket| ticket.index)
            .collect::<Vec<_>>(),
        [1, 2]
    );
    assert!(timeline.requests().is_empty());
    accept(&mut timeline, tickets[0], &entry(950, "before"));
    accept(&mut timeline, tickets[1], &entry(1000, "boundary"));
    assert_eq!(timeline.complete(tickets[1], 200, b""), None);
    let due = timeline.observe(media, sample(1000, 100, 1.0, State::Playing));
    assert_eq!(
        due.iter().map(|item| item.position_ms).collect::<Vec<_>>(),
        [950, 1000]
    );
    assert_eq!(
        timeline
            .requests()
            .iter()
            .map(|ticket| ticket.index)
            .collect::<Vec<_>>(),
        [3]
    );
    assert!(timeline.requests().is_empty());
}

#[test]
fn seek_pause_timeout_and_disconnect_do_not_backfill() {
    let (mut timeline, media) = start();
    timeline.observe(media, sample(0, 0, 1.0, State::Playing));
    let abandoned = timeline.requests()[0];
    assert!(timeline
        .observe(media, sample(500, 10, 1.0, State::Seeking))
        .is_empty());
    assert_eq!(
        timeline.complete(abandoned, 200, &entry(600, "abandoned")),
        None
    );
    assert!(timeline.requests().is_empty());
    timeline.observe(media, sample(500, 30, 1.0, State::Playing));
    let fresh = timeline.requests()[0];
    let body = [
        entry(550, "pause"),
        entry(600, "resume"),
        entry(800, "gap"),
        entry(900, "fresh"),
    ]
    .concat();
    accept(&mut timeline, fresh, &body);
    for state in [State::Paused, State::Buffering] {
        assert!(timeline
            .observe(media, sample(580, 100, 1.0, state))
            .is_empty());
    }
    assert!(timeline
        .observe(media, sample(650, 140, 1.0, State::Playing))
        .is_empty());
    assert!(timeline
        .observe(media, sample(850, 1800, 1.0, State::Playing))
        .is_empty());
    assert_eq!(
        timeline.observe(media, sample(950, 1900, 1.0, State::Playing))[0].text,
        "fresh"
    );
    let Segment::Pending(pending_next) = timeline.segments[&2] else {
        panic!("expected pending segment");
    };
    timeline.reset_media();
    assert!(timeline.requests().is_empty());
    assert_eq!(
        timeline.complete(pending_next, 200, &entry(1000, "disconnected")),
        None
    );
    assert!(timeline
        .observe(media, sample(1000, 2000, 1.0, State::Playing))
        .is_empty());
}

#[test]
fn playback_rate_and_dense_output_are_bounded_without_replay() {
    for rate in [0.5, 1.0, 2.0] {
        let (mut timeline, media) = start();
        timeline.observe(media, sample(0, 0, rate, State::Playing));
        let ticket = timeline.requests()[0];
        let body = entry(0, "zero").repeat(MAX_DUE + 1);
        accept(&mut timeline, ticket, &body);
        let position = (100.0 * rate) as u64;
        assert_eq!(
            timeline
                .observe(media, sample(position, 100, rate, State::Playing))
                .len(),
            MAX_DUE
        );
        assert!(timeline
            .observe(media, sample(position, 100, rate, State::Playing))
            .is_empty());
        assert!(timeline
            .observe(media, sample(position + 10, 120, rate, State::Playing))
            .is_empty());
    }
}

#[test]
fn backward_and_missed_seek_require_fresh_segment_tickets() {
    let (mut timeline, media) = start();
    timeline.observe(media, sample(100, 0, 1.0, State::Playing));
    let old = timeline.requests()[0];
    assert!(timeline
        .observe(media, sample(900, 10, 1.0, State::Playing))
        .is_empty());
    assert_eq!(timeline.complete(old, 200, &entry(200, "old")), None);
    let after_jump = timeline.requests()[0];
    assert!(timeline
        .observe(media, sample(100, 20, 1.0, State::Playing))
        .is_empty());
    assert_eq!(
        timeline.complete(after_jump, 200, &entry(200, "old again")),
        None
    );
    let new = timeline.requests()[0];
    accept(&mut timeline, new, &entry(200, "revisited"));
    assert_eq!(
        timeline.observe(media, sample(200, 120, 1.0, State::Playing))[0].text,
        "revisited"
    );
}

#[test]
fn end_clears_pending_loads_even_at_same_clock_time() {
    let (mut timeline, media) = start();
    timeline.observe(media, sample(100, 50, 1.0, State::Playing));
    let pending = timeline.requests()[0];
    assert!(timeline
        .observe(media, sample(100, 50, 1.0, State::Ended))
        .is_empty());
    assert_eq!(timeline.complete(pending, 200, b""), None);
    assert!(timeline.requests().is_empty());
}

#[test]
fn keeps_text_modes_but_not_advanced_or_script_content() {
    let mut segment = Vec::new();
    for mode in 0..=9 {
        segment.extend([0x0a, 5, 0x18, mode, 0x3a, 1, b'a']);
    }
    let modes: Vec<_> = decode_segment(&segment)
        .unwrap()
        .iter()
        .map(|item| item.mode)
        .collect();
    assert_eq!(modes, [1, 2, 3, 4, 5, 6]);
}

#[test]
fn empty_malformed_and_http_failure_remain_distinct() {
    assert_eq!(decode_segment(b""), Ok(vec![]));
    let zero = decode_segment(&entry(0, "zero")).unwrap();
    assert_eq!(zero[0].position_ms, 0);
    assert_eq!(
        decode_segment(br#"{"code":-352}"#),
        Err(SegmentError::Malformed)
    );
    assert_eq!(
        decode_segment(&[0x0a, 0x02, 0x18]),
        Err(SegmentError::Malformed)
    );
    assert_eq!(
        decode_segment(&vec![0; MAX_SEGMENT_BYTES + 1]),
        Err(SegmentError::TooLarge)
    );
    let (mut timeline, media) = start();
    timeline.observe(media, sample(0, 0, 1.0, State::Playing));
    let tickets = timeline.requests();
    assert_eq!(
        timeline.complete(tickets[0], 403, b""),
        Some(Err(SegmentError::Http(403)))
    );
    accept(&mut timeline, tickets[1], b"");
    assert!(timeline.requests().is_empty());
}
