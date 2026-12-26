use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use percent_encoding::{utf8_percent_encode, AsciiSet, CONTROLS};
use serde::{Deserialize, Serialize};

// ── URLs & constants ──

pub(crate) const DANMU_INFO_URL: &str =
    "https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo";
pub(crate) const ROOM_INIT_URL: &str = "https://api.live.bilibili.com/room/v1/Room/room_init";
pub(crate) const ROOM_BASE_INFO_URL: &str =
    "https://api.live.bilibili.com/xlive/web-room/v1/index/getRoomBaseInfo";
pub(crate) const ROOM_INFO_URL: &str =
    "https://api.live.bilibili.com/xlive/web-room/v1/index/getInfoByRoom";
pub(crate) const NAV_URL: &str = "https://api.bilibili.com/x/web-interface/nav";
pub(crate) const BUVID_URL: &str = "https://api.bilibili.com/x/frontend/finger/spi";
pub(crate) const SPACE_INFO_URL: &str = "https://api.bilibili.com/x/space/acc/info";
pub(crate) const HEADER_SIZE: usize = 16;
pub(crate) const HEARTBEAT_INTERVAL: Duration = Duration::from_secs(30);
pub(crate) const BROWSER_USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
pub(crate) const WBI_ENCODE_SET: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'"')
    .add(b'#')
    .add(b'$')
    .add(b'%')
    .add(b'&')
    .add(b'+')
    .add(b',')
    .add(b'/')
    .add(b':')
    .add(b';')
    .add(b'<')
    .add(b'=')
    .add(b'>')
    .add(b'?')
    .add(b'@')
    .add(b'[')
    .add(b'\\')
    .add(b']')
    .add(b'^')
    .add(b'`')
    .add(b'{')
    .add(b'|')
    .add(b'}');
pub(crate) const WBI_MIXIN_KEY_ENC_TAB: [usize; 64] = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29,
    28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25,
    54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];
pub(crate) const RECONNECT_DELAYS: [Duration; 5] = [
    Duration::from_secs(1),
    Duration::from_secs(2),
    Duration::from_secs(5),
    Duration::from_secs(10),
    Duration::from_secs(20),
];
pub(crate) const DANMAKU_FLUSH_INTERVAL: Duration = Duration::from_millis(150);
pub(crate) const DANMAKU_BUFFER_MAX: usize = 100;
pub(crate) static ANCHOR_NAME_CACHE: LazyLock<Mutex<HashMap<u64, String>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

// ── Public API types ──

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveMessage {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room_id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sender_uid: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_room_fan_medal: Option<CurrentRoomFanMedal>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_room_fan_medal_level: Option<u32>,
    pub kind: LiveMessageKind,
    pub user: String,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub segments: Option<Vec<LiveMessageSegment>>,
    #[serde(skip_serializing_if = "is_false")]
    pub is_self: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gift_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gift_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gift_id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gift_icon_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guard_level: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guard_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub super_chat_price: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub super_chat_duration: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub super_chat_color: Option<String>,
    #[serde(skip_serializing)]
    pub(crate) source_command: Option<String>,
    #[serde(skip_serializing)]
    pub(crate) source_message_id: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CurrentRoomFanMedal {
    Yes,
    No,
    Unknown,
}

fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LiveMessageSegment {
    #[serde(rename = "type")]
    pub segment_type: LiveMessageSegmentKind,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(skip_serializing_if = "is_false")]
    pub is_large: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum LiveMessageSegmentKind {
    #[serde(rename = "text")]
    Text,
    #[serde(rename = "emote")]
    Emote,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LiveMessageKind {
    #[serde(rename = "danmaku")]
    Danmaku,
    #[serde(rename = "gift")]
    Gift,
    #[serde(rename = "guard")]
    Guard,
    #[serde(rename = "super_chat")]
    SuperChat,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DanmakuRoomBatch {
    pub session_id: String,
    pub room_id: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anchor_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fan_medal_name: Option<String>,
    pub active_source_count: usize,
    pub messages: Vec<LiveMessage>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OnlineRankCountUpdate {
    pub session_id: String,
    pub room_id: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anchor_name: Option<String>,
    pub count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiTestStep {
    pub key: String,
    pub label: String,
    pub status: String,
    pub duration_ms: u64,
    pub message: String,
    pub detail: String,
}

// ── Internal types ──

#[derive(Debug, Deserialize)]
pub(crate) struct ApiResponse<T> {
    pub(crate) code: i32,
    #[serde(default)]
    pub(crate) message: String,
    pub(crate) data: Option<T>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct MasterInfoData {
    pub(crate) info: MasterInfo,
    pub(crate) medal_name: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct MasterInfo {
    pub(crate) uid: u64,
}

#[derive(Debug, Deserialize)]
pub(crate) struct NavData {
    #[serde(rename = "wbi_img")]
    pub(crate) wbi_img: WbiImg,
}

#[derive(Debug, Deserialize)]
pub(crate) struct WbiImg {
    #[serde(rename = "img_url")]
    pub(crate) img_url: String,
    #[serde(rename = "sub_url")]
    pub(crate) sub_url: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct BuvidData {
    #[serde(rename = "b_3")]
    pub(crate) b_3: String,
    #[serde(rename = "b_4")]
    pub(crate) b_4: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct DanmuInfo {
    pub(crate) token: String,
    #[serde(rename = "host_list")]
    pub(crate) host_list: Vec<DanmuHost>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct DanmuHost {
    pub(crate) host: String,
    #[serde(rename = "wss_port")]
    pub(crate) wss_port: u16,
}

#[derive(Debug, Deserialize)]
pub(crate) struct RoomInitData {
    pub(crate) room_id: u64,
    pub(crate) uid: u64,
    pub(crate) live_status: u8,
}

#[derive(Debug, Deserialize)]
pub(crate) struct SpaceInfo {
    pub(crate) name: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct RoomBaseInfoData {
    #[serde(rename = "by_room_ids")]
    pub(crate) by_room_ids: HashMap<String, RoomBaseInfo>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct RoomBaseInfo {
    pub(crate) uid: u64,
    pub(crate) uname: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct RoomInfoByRoom {
    #[serde(rename = "anchor_info")]
    pub(crate) anchor_info: AnchorInfo,
}

#[derive(Debug, Deserialize)]
pub(crate) struct AnchorInfo {
    #[serde(rename = "base_info")]
    pub(crate) base_info: AnchorBaseInfo,
}

#[derive(Debug, Deserialize)]
pub(crate) struct AnchorBaseInfo {
    pub(crate) uname: String,
}

pub(crate) enum ConnectionResult {
    NotLive,
}

pub(crate) struct DeviceCookie {
    pub(crate) buvid3: String,
    pub(crate) cookie: String,
}

pub(crate) struct UserConnectionError {
    pub(crate) status: &'static str,
    pub(crate) message: String,
    pub(crate) is_terminal: bool,
}

pub(crate) struct Packet {
    pub(crate) operation: u32,
    pub(crate) payload: Vec<u8>,
}

// ── WBI helpers ──

pub(crate) fn extract_url_file_stem(url: &str) -> Result<String, String> {
    let filename = url
        .rsplit('/')
        .next()
        .ok_or_else(|| format!("WBI 图片 URL 无效：{}", url))?;
    let stem = filename
        .split('.')
        .next()
        .ok_or_else(|| format!("WBI 图片文件名无效：{}", filename))?;
    Ok(stem.to_string())
}

pub(crate) fn mixin_key(raw_key: &str) -> String {
    WBI_MIXIN_KEY_ENC_TAB
        .iter()
        .filter_map(|index| raw_key.chars().nth(*index))
        .take(32)
        .collect()
}

pub(crate) fn filter_wbi_value(value: &str) -> String {
    value
        .chars()
        .filter(|character| !matches!(character, '!' | '\'' | '(' | ')' | '*'))
        .collect()
}

pub(crate) fn encode_wbi_component(value: &str) -> String {
    utf8_percent_encode(value, WBI_ENCODE_SET).to_string()
}

pub(crate) fn response_size_summary(bytes: &[u8]) -> String {
    format!("<response body omitted; {} bytes>", bytes.len())
}

pub(crate) fn cached_anchor_name(uid: u64) -> Option<String> {
    ANCHOR_NAME_CACHE
        .lock()
        .ok()
        .and_then(|cache| cache.get(&uid).cloned())
}

pub(crate) fn cache_anchor_name(uid: u64, anchor_name: &str) {
    if let Ok(mut cache) = ANCHOR_NAME_CACHE.lock() {
        cache.insert(uid, anchor_name.to_string());
    }
}

pub(crate) fn param_value(params: &[(String, String)], key: &str) -> Option<String> {
    params
        .iter()
        .find_map(|(param_key, value)| (param_key == key).then(|| value.clone()))
}

pub(crate) fn compact_token(value: &str) -> String {
    let char_count = value.chars().count();
    if char_count <= 12 {
        return value.to_string();
    }
    let prefix: String = value.chars().take(6).collect();
    let suffix: String = value
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("{}...{}", prefix, suffix)
}

pub(crate) fn elapsed_ms(started_at: std::time::Instant) -> u64 {
    started_at.elapsed().as_millis().min(u128::from(u64::MAX)) as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn message() -> LiveMessage {
        LiveMessage {
            id: "message-1".to_string(),
            room_id: Some(6),
            sender_uid: None,
            current_room_fan_medal: None,
            current_room_fan_medal_level: None,
            kind: LiveMessageKind::Danmaku,
            user: "观众".to_string(),
            text: "内容".to_string(),
            segments: None,
            is_self: false,
            timestamp: None,
            gift_name: None,
            gift_count: None,
            gift_id: None,
            gift_icon_url: None,
            guard_level: None,
            guard_name: None,
            super_chat_price: None,
            super_chat_duration: None,
            super_chat_color: None,
            source_command: None,
            source_message_id: None,
        }
    }

    #[test]
    fn room_batch_serializes_only_safe_room_context() {
        let batch = DanmakuRoomBatch {
            session_id: "session-2".into(),
            room_id: 6,
            anchor_name: Some("主播".into()),
            fan_medal_name: Some("粉丝牌".into()),
            active_source_count: 2,
            messages: vec![message()],
        };

        let value = serde_json::to_value(batch).expect("json");
        let mut keys = value
            .as_object()
            .expect("batch object")
            .keys()
            .cloned()
            .collect::<Vec<_>>();
        keys.sort();
        assert_eq!(
            keys,
            vec![
                "activeSourceCount".to_string(),
                "anchorName".to_string(),
                "fanMedalName".to_string(),
                "messages".to_string(),
                "roomId".to_string(),
                "sessionId".to_string(),
            ]
        );
        assert_eq!(value["sessionId"], "session-2");
        assert_eq!(value["activeSourceCount"], 2);
        for forbidden in ["generation", "anchorUid", "cookie", "token"] {
            assert!(value.get(forbidden).is_none());
        }
    }

    #[test]
    fn response_size_summary_omits_response_body() {
        let body = "SESSDATA=secret\n用户正文";
        let summary = response_size_summary(body.as_bytes());

        assert_eq!(summary, "<response body omitted; 28 bytes>");
        assert!(!summary.contains("secret"));
        assert!(!summary.contains("用户正文"));
    }
}
