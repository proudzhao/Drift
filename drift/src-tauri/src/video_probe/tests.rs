use super::*;
use serde_json::json;

fn decode(stream: &mut impl Read) -> io::Result<Option<Vec<u8>>> {
    read_frame(stream, |_| Ok(()))
}

#[test]
fn network_protocol_accepts_only_single_page_pgc_routes() {
    let mut receiver = Receiver::new(DANMAKU_PROTOCOL);
    let mut start = message("start", 0, 0);
    start.payload = Payload::Start {
        protocol: DANMAKU_PROTOCOL,
    };
    assert_eq!(receiver.apply(1, &start), "started");
    assert_eq!(
        receiver.apply(1, &message("invalidate", 1, 1)),
        "invalidated"
    );
    for (sequence, media_id, page, expected) in [
        (2, "ss1172", 1, "sampled"),
        (3, "ep21265", 1, "sampled"),
        (4, "ep21265", 2, "invalid-sample"),
        (5, "ss-1", 1, "invalid-sample"),
    ] {
        let sample = serde_json::from_value(json!({
            "kind":"sample", "session":"selenium", "generation":1, "sequence":sequence,
            "mediaId":media_id, "page":page, "positionMs":0, "playbackRate":1,
            "state":"playing", "seeking":false, "identity":{"cid":91549662,"ready":true}
        }))
        .unwrap();
        assert_eq!(receiver.apply(1, &sample), expected);
    }
}

#[test]
fn network_protocol_requires_identity_on_the_current_generation() {
    let mut receiver = Receiver::new(DANMAKU_PROTOCOL);
    assert_eq!(
        receiver.apply(1, &message("start", 0, 0)),
        "protocol-mismatch"
    );
    let mut start = message("start", 0, 0);
    start.payload = Payload::Start {
        protocol: DANMAKU_PROTOCOL,
    };
    assert_eq!(receiver.apply(1, &start), "started");
    assert_eq!(
        receiver.apply(1, &message("invalidate", 1, 1)),
        "invalidated"
    );
    assert_eq!(
        receiver.apply(1, &message("sample", 2, 1)),
        "invalid-sample"
    );
    let mut sample = message("sample", 3, 1);
    let Payload::Sample { identity, .. } = &mut sample.payload else {
        unreachable!()
    };
    *identity = Some(Identity {
        cid: Some(133001285),
        ready: false,
    });
    assert_eq!(receiver.apply(1, &sample), "sampled");
    assert_eq!(
        receiver.apply(1, &message("invalidate", 4, 2)),
        "invalidated"
    );
    sample.sequence = 5;
    assert_eq!(receiver.apply(1, &sample), "stale-generation");
}

fn message(kind: &str, sequence: u64, generation: u64) -> Message {
    let mut value = json!({"kind":kind, "session":"selenium", "sequence":sequence});
    match kind {
        "start" => value["protocol"] = json!(1),
        "invalidate" => value["generation"] = json!(generation),
        "sample" => {
            value["generation"] = json!(generation);
            value["bvid"] = json!("BV1nJ411z7fe");
            value["page"] = json!(1);
            value["positionMs"] = json!(0);
            value["playbackRate"] = json!(1);
            value["state"] = json!("playing");
            value["seeking"] = json!(false);
        }
        _ => {}
    }
    serde_json::from_value(value).unwrap()
}

#[test]
fn same_url_reloads_discard_each_old_generation() {
    let mut receiver = Receiver::new(PROTOCOL);
    assert_eq!(receiver.apply(1, &message("start", 0, 0)), "started");
    assert_eq!(
        receiver.apply(1, &message("sample", 1, 1)),
        "future-generation"
    );
    assert_eq!(
        receiver.apply(1, &message("invalidate", 2, 1)),
        "invalidated"
    );
    assert_eq!(receiver.apply(1, &message("sample", 3, 1)), "sampled");
    assert_eq!(
        receiver.apply(1, &message("invalidate", 4, 2)),
        "invalidated"
    );
    assert_eq!(
        receiver.apply(1, &message("sample", 5, 1)),
        "stale-generation"
    );
    assert_eq!(
        receiver.apply(1, &message("invalidate", 6, 3)),
        "invalidated"
    );
    assert_eq!(
        receiver.apply(1, &message("sample", 7, 2)),
        "stale-generation"
    );
    assert_eq!(receiver.apply(1, &message("sample", 8, 3)), "sampled");
    assert_eq!(
        receiver.apply(1, &message("sample", 8, 3)),
        "stale-sequence"
    );
    assert_eq!(
        receiver.apply(1, &message("sample", 7, 3)),
        "stale-sequence"
    );
}

#[test]
fn only_owner_can_sample_stop_or_release() {
    let mut receiver = Receiver::new(PROTOCOL);
    assert_eq!(receiver.apply(1, &message("start", 0, 0)), "started");
    assert_eq!(receiver.apply(2, &message("start", 0, 0)), "busy");
    assert_eq!(receiver.apply(2, &message("stop", 1, 0)), "not-owner");
    assert_eq!(receiver.apply(2, &message("sample", 2, 1)), "not-owner");
    assert!(!receiver.disconnect(2));
    let mut wrong_session = message("stop", 1, 0);
    wrong_session.session = "other".into();
    assert_eq!(receiver.apply(1, &wrong_session), "not-owner");
    assert_eq!(receiver.apply(1, &message("stop", 1, 0)), "stopped");
    assert_eq!(receiver.apply(1, &message("sample", 2, 1)), "not-owner");
    assert_eq!(receiver.apply(2, &message("start", 0, 0)), "started");
    assert!(receiver.disconnect(2));
    assert_eq!(receiver.apply(3, &message("start", 0, 0)), "started");
}

#[test]
fn rejects_wrong_version_without_claiming_session() {
    let mut receiver = Receiver::new(PROTOCOL);
    let wrong_version = serde_json::from_value(json!({
        "kind":"start", "session":"future", "sequence":0, "protocol":2
    }))
    .unwrap();
    assert_eq!(receiver.apply(1, &wrong_version), "protocol-mismatch");
    assert_eq!(receiver.apply(2, &message("start", 0, 0)), "started");
}

#[test]
fn live_request_only_accepts_a_single_strict_v2_room_number() {
    let request = br#"{"kind":"connect-live","protocol":2,"roomId":76}"#;
    assert_eq!(
        live_reply(request, false, |room_id| {
            assert_eq!(room_id, 76);
            "live-requested"
        }),
        "live-requested"
    );
    assert_eq!(
        live_reply(request, true, |_| unreachable!()),
        "invalid-message"
    );
    for invalid in [
        json!({"kind":"connect-live","protocol":1,"roomId":76}),
        json!({"kind":"connect-live","protocol":2,"roomId":0}),
        json!({"kind":"connect-live","protocol":2,"roomId":9007199254740992_u64}),
        json!({"kind":"connect-live","protocol":2,"roomId":"76"}),
        json!({"kind":"connect-live","protocol":2,"roomId":76,"session":"video"}),
        json!({"kind":"connect-live","protocol":2,"roomId":76,"url":"unexpected"}),
        json!({"kind":"connect-live","protocol":2,"roomId":76,"cookie":"unexpected"}),
    ] {
        assert_eq!(
            live_reply(
                &serde_json::to_vec(&invalid).unwrap(),
                false,
                |_| unreachable!()
            ),
            "invalid-message"
        );
    }
}

#[cfg(target_os = "macos")]
#[test]
fn standalone_receiver_rejects_live_without_interrupting_video() {
    let mut receiver = Receiver::new(PROTOCOL);
    assert_eq!(receiver.apply(1, &message("start", 0, 0)), "started");
    let receiver = Mutex::new(receiver);
    let (server, mut client) = Stream::pair().unwrap();
    let request = br#"{"kind":"connect-live","protocol":2,"roomId":76}"#;
    client
        .write_all(&(request.len() as u32).to_ne_bytes())
        .unwrap();
    client.write_all(request).unwrap();
    handle_connection(server, &receiver, 2, None, None);
    assert_eq!(
        decode(&mut client).unwrap().unwrap(),
        br#"{"kind":"receiver-unavailable"}"#
    );
    assert!(decode(&mut client).unwrap().is_none());
    assert!(receiver.lock().unwrap().disconnect(1));
}

#[test]
fn frame_limit_and_json_are_checked() {
    assert!(decode(&mut &[][..]).unwrap().is_none());
    for size in [0_u32, 4097] {
        assert_eq!(
            decode(&mut &size.to_ne_bytes()[..]).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
    }
    let mut partial_body = 4_u32.to_ne_bytes().to_vec();
    partial_body.push(b'{');
    for mut bytes in [&partial_body[..2], partial_body.as_slice()] {
        assert_eq!(
            decode(&mut bytes).unwrap_err().kind(),
            io::ErrorKind::UnexpectedEof
        );
    }
    assert!(serde_json::from_slice::<Message>(b"not-json").is_err());
    assert!(serde_json::from_value::<Message>(json!({"kind":"start", "session":"example", "sequence":0, "protocol":1, "cookie":"unexpected"})).is_err());
    let mut frame = Vec::new();
    write_reply(&mut frame, "started", None).unwrap();
    assert_eq!(
        decode(&mut frame.as_slice()).unwrap().unwrap(),
        b"{\"kind\":\"started\"}"
    );
}

#[cfg(target_os = "macos")]
#[test]
fn socket_disconnect_releases_session_for_a_new_connection() {
    let receiver = Mutex::new(Receiver::new(PROTOCOL));
    thread::scope(|scope| {
        let receiver = &receiver;
        for connection in 1..=2 {
            let (server, mut client) = Stream::pair().unwrap();
            let worker =
                scope.spawn(move || handle_connection(server, receiver, connection, None, None));
            client.set_read_timeout(Some(IO_TIMEOUT)).unwrap();
            let start = br#"{"kind":"start","protocol":1,"session":"probe","sequence":0}"#;
            client
                .write_all(&(start.len() as u32).to_ne_bytes())
                .unwrap();
            client.write_all(start).unwrap();
            assert_eq!(
                decode(&mut client).unwrap().unwrap(),
                br#"{"kind":"started"}"#
            );
            drop(client);
            worker.join().unwrap();
        }
    });
    assert!(receiver.lock().unwrap().session.is_none());
}
