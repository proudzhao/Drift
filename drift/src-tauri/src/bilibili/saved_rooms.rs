use super::http::MASTER_INFO_URL;
use super::types::{ApiResponse, BROWSER_USER_AGENT, ROOM_BASE_INFO_URL};
use reqwest::{header, Client, RequestBuilder, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, sync::LazyLock, time::Duration};

static CLIENT: LazyLock<Client> = LazyLock::new(Client::new);

fn can_refresh(window: &tauri::WebviewWindow) -> bool {
    window.label() == "control"
        && window.is_visible().unwrap_or(false)
        && !window.is_minimized().unwrap_or(true)
}

fn public_request(url: &str) -> RequestBuilder {
    CLIENT
        .get(url)
        .timeout(Duration::from_secs(8))
        .header(header::ACCEPT, "application/json, text/plain, */*")
        .header(header::USER_AGENT, BROWSER_USER_AGENT)
        .header(header::REFERER, "https://live.bilibili.com/")
}

async fn fetch_data(request: RequestBuilder) -> Result<Value, String> {
    let response = request
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|_| "无法获取直播间资料")?
        .json::<ApiResponse<Value>>()
        .await
        .map_err(|_| "直播间资料格式异常")?;
    if response.code != 0 {
        return Err(format!("直播间资料查询失败：{}", response.code));
    }
    response.data.ok_or_else(|| "缺少直播间资料".to_string())
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub(crate) struct RoomDetails {
    #[serde(skip_serializing)]
    room_id: u64,
    #[serde(default, skip_serializing)]
    short_id: u64,
    uid: u64,
    uname: String,
    title: String,
    live_status: u8,
}

fn match_rooms(data: Value, requested: &[u64]) -> HashMap<u64, RoomDetails> {
    let mut rooms = HashMap::new();
    let Some(entries) = data.get("by_room_ids").and_then(Value::as_object) else {
        return rooms;
    };
    for entry in entries.values() {
        let Ok(room) = RoomDetails::deserialize(entry) else {
            continue;
        };
        if room.uid == 0 || room.room_id == 0 {
            continue;
        }
        for id in [room.room_id, room.short_id] {
            if id != 0 && requested.contains(&id) {
                rooms.insert(id, room.clone());
            }
        }
    }
    rooms
}

#[tauri::command]
pub(crate) async fn get_saved_room_details(
    window: tauri::WebviewWindow,
    room_ids: Vec<u64>,
) -> Result<Option<HashMap<u64, RoomDetails>>, String> {
    if !can_refresh(&window) {
        return Ok(None);
    }
    if room_ids.is_empty() || room_ids.len() > 20 || room_ids.contains(&0) {
        return Err("房间号列表无效".into());
    }
    let ids: Vec<_> = room_ids.iter().map(|id| ("room_ids", id)).collect();
    let request = public_request(ROOM_BASE_INFO_URL)
        .query(&ids)
        .query(&[("req_biz", "web_room_componet")]);
    Ok(Some(match_rooms(fetch_data(request).await?, &room_ids)))
}

fn avatar_url(data: &Value, uid: u64) -> Option<String> {
    let info = data.get("info")?;
    if info.get("uid")?.as_u64()? != uid {
        return None;
    }
    let mut url = Url::parse(info.get("face")?.as_str()?.trim()).ok()?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.host_str()?.ends_with(".hdslb.com")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    url.set_scheme("https").ok()?;
    Some(url.to_string())
}

#[tauri::command]
pub(crate) async fn get_saved_room_avatar(
    window: tauri::WebviewWindow,
    uid: u64,
) -> Result<Option<String>, String> {
    if !can_refresh(&window) || uid == 0 {
        return Ok(None);
    }
    let data = fetch_data(public_request(MASTER_INFO_URL).query(&[("uid", uid)])).await?;
    avatar_url(&data, uid)
        .map(Some)
        .ok_or_else(|| "缺少有效主播头像".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_short_and_real_ids_without_crossing_rooms() {
        let data = json!({"by_room_ids": {
            "12345": {"room_id":12345,"short_id":6,"uid":8,"uname":"主播","title":"标题","live_status":2},
            "12346": {"room_id":12346,"short_id":7,"uid":9},
            "12347": {"room_id":12347,"uid":10,"uname":"其他","title":"其他","live_status":1}
        }});
        let rooms = match_rooms(data, &[6, 12345, 7]);
        assert_eq!(rooms.len(), 2);
        assert_eq!(rooms[&6].uid, rooms[&12345].uid);
        assert_eq!(
            json!(rooms[&6]),
            json!({"uid":8,"uname":"主播","title":"标题","liveStatus":2})
        );
    }

    #[test]
    fn requires_matching_uid_and_https_cdn_avatar() {
        let data = json!({"info":{"uid":8,"face":"http://i2.hdslb.com/face.jpg"}});
        assert_eq!(
            avatar_url(&data, 8).as_deref(),
            Some("https://i2.hdslb.com/face.jpg")
        );
        assert!(avatar_url(&data, 9).is_none());
        let other = json!({"info":{"uid":8,"face":"https://i2.hdslb.com.example.org/a"}});
        assert!(avatar_url(&other, 8).is_none());
    }
}
