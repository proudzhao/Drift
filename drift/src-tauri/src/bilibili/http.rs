use super::types::{
    cache_anchor_name, cached_anchor_name, response_size_summary, ApiResponse, BuvidData, DanmuInfo,
    DeviceCookie, MasterInfoData, NavData, RoomBaseInfoData, RoomInfoByRoom, RoomInitData,
    SpaceInfo, BROWSER_USER_AGENT, BUVID_URL, DANMU_INFO_URL, NAV_URL, ROOM_BASE_INFO_URL,
    ROOM_INFO_URL, ROOM_INIT_URL, SPACE_INFO_URL,
};
use super::types::{encode_wbi_component, extract_url_file_stem, filter_wbi_value, mixin_key};
use reqwest::header::{ACCEPT, REFERER, USER_AGENT};
use std::collections::HashMap;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tracing::{debug, warn};

pub(super) const MASTER_INFO_URL: &str = "https://api.live.bilibili.com/live_user/v1/Master/info";

#[derive(serde::Deserialize)]
struct GiftConfig {
    list: Vec<GiftEntry>,
}

#[derive(serde::Deserialize)]
struct GiftEntry {
    id: Option<u64>,
    img_basic: Option<String>,
}

fn parse_gift_icons(body: &[u8]) -> Result<HashMap<u64, String>, String> {
    let response = serde_json::from_slice::<ApiResponse<GiftConfig>>(body)
        .map_err(|error| format!("礼物目录解析失败：{error}"))?;
    if response.code != 0 {
        return Err(format!("礼物目录返回错误：{}", response.code));
    }
    let data = response.data.ok_or("礼物目录缺少 data 字段")?;
    let icons: HashMap<_, _> = data
        .list
        .into_iter()
        .filter_map(|gift| {
            let id = gift.id.filter(|id| *id > 0)?;
            let icon = super::protocol::gift_icon_url(gift.img_basic.as_deref()?)?;
            Some((id, icon))
        })
        .collect();
    if icons.is_empty() {
        return Err("礼物目录缺少可用图标".to_string());
    }
    Ok(icons)
}

#[tauri::command]
pub(crate) async fn get_gift_icons() -> Result<HashMap<u64, String>, String> {
    let bytes = reqwest::Client::new()
        .get("https://api.live.bilibili.com/xlive/web-room/v1/giftPanel/giftConfig")
        .query(&[("platform", "pc"), ("source", "live")])
        .header(ACCEPT, "application/json")
        .header(USER_AGENT, BROWSER_USER_AGENT)
        .header(REFERER, "https://live.bilibili.com/")
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|error| format!("礼物目录请求失败：{error}"))?
        .bytes()
        .await
        .map_err(|error| format!("礼物目录读取失败：{error}"))?;
    parse_gift_icons(&bytes)
}

pub(crate) fn parse_anchor_fan_medal_name(
    body: &[u8],
    expected_uid: u64,
) -> Result<Option<String>, String> {
    let response = serde_json::from_slice::<ApiResponse<MasterInfoData>>(body)
        .map_err(|error| format!("主播粉丝牌 JSON 解析失败：{error}"))?;
    if response.code != 0 {
        return Err(format!("主播粉丝牌返回错误：{}", response.code));
    }
    let data = response
        .data
        .ok_or_else(|| "主播粉丝牌响应缺少 data 字段".to_string())?;
    if data.info.uid != expected_uid {
        return Err("主播粉丝牌响应 UID 不匹配".to_string());
    }
    let medal_name = data.medal_name.trim();
    Ok((!medal_name.is_empty()).then(|| medal_name.to_string()))
}

pub(crate) async fn fetch_anchor_fan_medal_name(uid: u64) -> Result<Option<String>, String> {
    debug!(target: "drift::bilibili.http", anchor_uid = uid, "requesting anonymous anchor fan medal metadata");
    let response = reqwest::Client::new()
        .get(MASTER_INFO_URL)
        .header(ACCEPT, "application/json, text/plain, */*")
        .header(USER_AGENT, BROWSER_USER_AGENT)
        .header(REFERER, "https://live.bilibili.com/")
        .query(&[("uid", uid)])
        .send()
        .await
        .map_err(|error| format!("主播粉丝牌请求失败：{error}"))?;

    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("主播粉丝牌响应读取失败：{error}"))?;
    if !status.is_success() {
        return Err(format!("主播粉丝牌 HTTP {status}"));
    }

    parse_anchor_fan_medal_name(&bytes, uid)
}

pub(crate) async fn fetch_room_info(room_id: u64, cookie: &str) -> Result<RoomInfoByRoom, String> {
    debug!(target: "drift::bilibili.http", room_id, "requesting room info");
    let response = reqwest::Client::new()
        .get(ROOM_INFO_URL)
        .header(ACCEPT, "application/json, text/plain, */*")
        .header(USER_AGENT, BROWSER_USER_AGENT)
        .header(REFERER, "https://live.bilibili.com/")
        .header("Cookie", cookie)
        .query(&[("room_id", room_id)])
        .send()
        .await
        .map_err(|error| format!("直播间信息请求失败：{}", error))?;

    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("直播间信息响应读取失败：{}", error))?;

    if !status.is_success() {
        return Err(format!(
            "直播间信息 HTTP {}：{}",
            status,
            response_size_summary(&bytes)
        ));
    }

    let response =
        serde_json::from_slice::<ApiResponse<RoomInfoByRoom>>(&bytes).map_err(|error| {
            format!(
                "直播间信息 JSON 解析失败：{}；响应大小：{}",
                error,
                response_size_summary(&bytes)
            )
        })?;

    if response.code != 0 {
        return Err(format!(
            "房间号不存在或不可访问：{} {}",
            response.code, response.message
        ));
    }

    response
        .data
        .ok_or_else(|| "直播间信息响应缺少 data 字段".to_string())
}

pub(crate) async fn resolve_anchor_name(room_id: u64, uid: u64, cookie: &str) -> Option<String> {
    if let Some(anchor_name) = cached_anchor_name(uid) {
        debug!(target: "drift::bilibili.http", room_id, anchor_uid = uid, "using cached anchor name");
        return Some(anchor_name);
    }

    match fetch_room_base_anchor_name(room_id, uid, cookie).await {
        Ok(anchor_name) => {
            cache_anchor_name(uid, &anchor_name);
            return Some(anchor_name);
        }
        Err(error) => warn!(
            target: "drift::bilibili.http",
            room_id,
            anchor_uid = uid,
            error = %error,
            "room base info request failed; trying anchor profile fallback"
        ),
    }

    match fetch_anchor_name(uid, cookie).await {
        Ok(anchor_name) => {
            cache_anchor_name(uid, &anchor_name);
            return Some(anchor_name);
        }
        Err(error) => warn!(
            target: "drift::bilibili.http",
            room_id,
            anchor_uid = uid,
            error = %error,
            "anchor profile request failed; trying room info fallback"
        ),
    }

    match fetch_room_info(room_id, cookie).await {
        Ok(room_info) => {
            let anchor_name = room_info.anchor_info.base_info.uname;
            cache_anchor_name(uid, &anchor_name);
            Some(anchor_name)
        }
        Err(error) => {
            warn!(
                target: "drift::bilibili.http",
                room_id,
                error = %error,
                "room info fallback failed; continuing without anchor metadata"
            );
            None
        }
    }
}

pub(crate) async fn fetch_room_base_anchor_name(
    room_id: u64,
    uid: u64,
    cookie: &str,
) -> Result<String, String> {
    debug!(target: "drift::bilibili.http", room_id, "requesting room base info");
    let response = reqwest::Client::new()
        .get(ROOM_BASE_INFO_URL)
        .header(ACCEPT, "application/json, text/plain, */*")
        .header(USER_AGENT, BROWSER_USER_AGENT)
        .header(REFERER, "https://live.bilibili.com/")
        .header("Cookie", cookie)
        .query(&[
            ("room_ids", room_id.to_string()),
            ("req_biz", "web_room_componet".to_string()),
        ])
        .send()
        .await
        .map_err(|error| format!("直播间基础信息请求失败：{}", error))?;

    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("直播间基础信息响应读取失败：{}", error))?;

    if !status.is_success() {
        return Err(format!(
            "直播间基础信息 HTTP {}：{}",
            status,
            response_size_summary(&bytes)
        ));
    }

    let response =
        serde_json::from_slice::<ApiResponse<RoomBaseInfoData>>(&bytes).map_err(|error| {
            format!(
                "直播间基础信息 JSON 解析失败：{}；响应大小：{}",
                error,
                response_size_summary(&bytes)
            )
        })?;

    if response.code != 0 {
        return Err(format!(
            "直播间基础信息返回错误：{} {}",
            response.code, response.message
        ));
    }

    let data = response
        .data
        .ok_or_else(|| "直播间基础信息响应缺少 data 字段".to_string())?;
    let room = data
        .by_room_ids
        .get(&room_id.to_string())
        .or_else(|| data.by_room_ids.values().find(|room| room.uid == uid))
        .ok_or_else(|| "直播间基础信息缺少当前房间".to_string())?;

    if room.uname.trim().is_empty() {
        return Err("直播间基础信息缺少 uname 字段".to_string());
    }

    Ok(room.uname.clone())
}

pub(crate) async fn fetch_danmu_info(room_id: u64, cookie: &str) -> Result<DanmuInfo, String> {
    let wbi_params = build_wbi_params(room_id, cookie).await?;
    fetch_danmu_info_with_params(room_id, cookie, &wbi_params).await
}

pub(crate) async fn fetch_danmu_info_with_params(
    room_id: u64,
    cookie: &str,
    wbi_params: &[(String, String)],
) -> Result<DanmuInfo, String> {
    debug!(target: "drift::bilibili.http", room_id, "requesting getDanmuInfo");
    let response = reqwest::Client::new()
        .get(DANMU_INFO_URL)
        .header(ACCEPT, "application/json, text/plain, */*")
        .header(USER_AGENT, BROWSER_USER_AGENT)
        .header(REFERER, "https://live.bilibili.com/")
        .header("Cookie", cookie)
        .query(&wbi_params)
        .send()
        .await
        .map_err(|error| format!("getDanmuInfo 请求失败：{}", error))?;

    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("getDanmuInfo 响应读取失败：{}", error))?;

    if !status.is_success() {
        return Err(format!(
            "getDanmuInfo HTTP {}：{}",
            status,
            response_size_summary(&bytes)
        ));
    }

    let response = serde_json::from_slice::<ApiResponse<DanmuInfo>>(&bytes).map_err(|error| {
        format!(
            "getDanmuInfo JSON 解析失败：{}；响应大小：{}",
            error,
            response_size_summary(&bytes)
        )
    })?;

    if response.code != 0 {
        warn!(
            target: "drift::bilibili.http",
            room_id,
            code = response.code,
            message = %response.message,
            "getDanmuInfo returned non-zero code"
        );
        return Err(format!(
            "getDanmuInfo 返回错误：{} {}",
            response.code, response.message
        ));
    }

    response
        .data
        .ok_or_else(|| "getDanmuInfo 响应缺少 data 字段".to_string())
}

pub(crate) async fn build_wbi_params(
    room_id: u64,
    cookie: &str,
) -> Result<Vec<(String, String)>, String> {
    let mixin_key = fetch_wbi_mixin_key(cookie).await?;
    build_wbi_params_with_mixin_key(room_id, &mixin_key)
}

pub(crate) fn build_wbi_params_with_mixin_key(
    room_id: u64,
    mixin_key: &str,
) -> Result<Vec<(String, String)>, String> {
    let wts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("系统时间异常：{}", error))?
        .as_secs()
        .to_string();
    let mut params = vec![
        ("id".to_string(), room_id.to_string()),
        ("type".to_string(), "0".to_string()),
        ("web_location".to_string(), "444.8".to_string()),
        ("wts".to_string(), wts),
    ];
    params.sort_by(|left, right| left.0.cmp(&right.0));

    let query = params
        .iter()
        .map(|(key, value)| {
            format!(
                "{}={}",
                encode_wbi_component(key),
                encode_wbi_component(&filter_wbi_value(value))
            )
        })
        .collect::<Vec<_>>()
        .join("&");
    let w_rid = format!("{:x}", md5::compute(format!("{}{}", query, mixin_key)));
    params.push(("w_rid".to_string(), w_rid));
    Ok(params)
}

pub(crate) async fn fetch_wbi_mixin_key(cookie: &str) -> Result<String, String> {
    debug!(target: "drift::bilibili.http", "requesting WBI nav keys");
    let response = reqwest::Client::new()
        .get(NAV_URL)
        .header(ACCEPT, "application/json, text/plain, */*")
        .header(USER_AGENT, BROWSER_USER_AGENT)
        .header(REFERER, "https://www.bilibili.com/")
        .header("Cookie", cookie)
        .send()
        .await
        .map_err(|error| format!("WBI nav 请求失败：{}", error))?;

    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("WBI nav 响应读取失败：{}", error))?;

    if !status.is_success() {
        return Err(format!(
            "WBI nav HTTP {}：{}",
            status,
            response_size_summary(&bytes)
        ));
    }

    let response = serde_json::from_slice::<ApiResponse<NavData>>(&bytes).map_err(|error| {
        format!(
            "WBI nav JSON 解析失败：{}；响应大小：{}",
            error,
            response_size_summary(&bytes)
        )
    })?;

    let data = response
        .data
        .ok_or_else(|| format!("WBI nav 返回错误：{} {}", response.code, response.message))?;
    let raw_key = format!(
        "{}{}",
        extract_url_file_stem(&data.wbi_img.img_url)?,
        extract_url_file_stem(&data.wbi_img.sub_url)?
    );
    Ok(mixin_key(&raw_key))
}

pub(crate) async fn fetch_room_init(room_id: u64) -> Result<RoomInitData, String> {
    debug!(target: "drift::bilibili.http", room_id, "requesting room_init");
    let response = reqwest::Client::new()
        .get(ROOM_INIT_URL)
        .header(ACCEPT, "application/json, text/plain, */*")
        .header(USER_AGENT, BROWSER_USER_AGENT)
        .header(REFERER, "https://live.bilibili.com/")
        .query(&[("id", room_id)])
        .send()
        .await
        .map_err(|error| format!("room_init 请求失败：{}", error))?;

    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("room_init 响应读取失败：{}", error))?;

    if !status.is_success() {
        return Err(format!(
            "room_init HTTP {}：{}",
            status,
            response_size_summary(&bytes)
        ));
    }

    let response =
        serde_json::from_slice::<ApiResponse<RoomInitData>>(&bytes).map_err(|error| {
            format!(
                "room_init JSON 解析失败：{}；响应大小：{}",
                error,
                response_size_summary(&bytes)
            )
        })?;

    if response.code != 0 {
        return Err(format!(
            "房间号不存在或不可访问：{} {}",
            response.code, response.message
        ));
    }

    response
        .data
        .ok_or_else(|| "room_init 响应缺少 data 字段".to_string())
}

pub(crate) async fn fetch_anchor_name(uid: u64, cookie: &str) -> Result<String, String> {
    debug!(target: "drift::bilibili.http", anchor_uid = uid, "requesting anchor profile");
    let response = reqwest::Client::new()
        .get(SPACE_INFO_URL)
        .header(ACCEPT, "application/json, text/plain, */*")
        .header(USER_AGENT, BROWSER_USER_AGENT)
        .header(REFERER, "https://space.bilibili.com/")
        .header("Cookie", cookie)
        .query(&[("mid", uid)])
        .send()
        .await
        .map_err(|error| format!("主播信息请求失败：{}", error))?;

    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("主播信息响应读取失败：{}", error))?;

    if !status.is_success() {
        return Err(format!(
            "主播信息 HTTP {}：{}",
            status,
            response_size_summary(&bytes)
        ));
    }

    let response = serde_json::from_slice::<ApiResponse<SpaceInfo>>(&bytes).map_err(|error| {
        format!(
            "主播信息 JSON 解析失败：{}；响应大小：{}",
            error,
            response_size_summary(&bytes)
        )
    })?;

    if response.code != 0 {
        return Err(format!(
            "主播信息返回错误：{} {}",
            response.code, response.message
        ));
    }

    let data = response
        .data
        .ok_or_else(|| "主播信息响应缺少 data 字段".to_string())?;
    if data.name.trim().is_empty() {
        return Err("主播信息响应缺少 name 字段".to_string());
    }

    Ok(data.name)
}

pub(crate) async fn fetch_buvid() -> Result<DeviceCookie, String> {
    debug!(target: "drift::bilibili.http", "requesting anonymous buvid");
    let response = reqwest::Client::new()
        .get(BUVID_URL)
        .header(ACCEPT, "application/json, text/plain, */*")
        .header(USER_AGENT, BROWSER_USER_AGENT)
        .header(REFERER, "https://www.bilibili.com/")
        .send()
        .await
        .map_err(|error| format!("buvid 请求失败：{}", error))?;

    let status = response.status();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("buvid 响应读取失败：{}", error))?;

    if !status.is_success() {
        return Err(format!(
            "buvid HTTP {}：{}",
            status,
            response_size_summary(&bytes)
        ));
    }

    let response = serde_json::from_slice::<ApiResponse<BuvidData>>(&bytes).map_err(|error| {
        format!(
            "buvid JSON 解析失败：{}；响应大小：{}",
            error,
            response_size_summary(&bytes)
        )
    })?;

    if response.code != 0 {
        return Err(format!(
            "buvid 返回错误：{} {}",
            response.code, response.message
        ));
    }

    let data = response
        .data
        .ok_or_else(|| "buvid 响应缺少 data 字段".to_string())?;
    let cookie = format!("buvid3={}; buvid4={};", data.b_3, data.b_4);
    Ok(DeviceCookie {
        buvid3: data.b_3,
        cookie,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gift_icons_distinguish_ids_and_skip_invalid_entries() {
        let body = r#"{"code":0,"data":{"list":[
            {"id":34391,"name":"人气票","img_basic":"https://s1.hdslb.com/a.png"},
            {"id":33987,"name":"人气票","img_basic":"https://s1.hdslb.com/b.png"},
            {"id":0,"img_basic":"https://s1.hdslb.com/c.png"},
            {"id":1,"img_basic":"https://example.org/d.png"},
            {"id":2,"gif":"https://s1.hdslb.com/e.gif"}
        ]}}"#;
        let icons = parse_gift_icons(body.as_bytes()).unwrap();
        assert_eq!(icons.len(), 2);
        assert_eq!(icons[&34391], "https://s1.hdslb.com/a.png");
        assert_eq!(icons[&33987], "https://s1.hdslb.com/b.png");
        assert!(parse_gift_icons(br#"{"code":-1,"data":null}"#).is_err());
        assert!(parse_gift_icons(br#"{"code":0,"data":{"list":[]}}"#).is_err());
    }

    #[test]
    fn parses_trimmed_fan_medal_for_matching_anchor() {
        let body = r#"{
          "code": 0,
          "message": "",
          "data": {
            "info": { "uid": 50333369, "uname": "赛事主播" },
            "medal_name": " 补给箱 ",
            "room_id": 14073662
          }
        }"#
        .as_bytes();
        assert_eq!(
            parse_anchor_fan_medal_name(body, 50333369).expect("parse"),
            Some("补给箱".to_string())
        );
    }

    #[test]
    fn rejects_mismatched_anchor_and_treats_blank_medal_as_absent() {
        let mismatch = r#"{"code":0,"data":{"info":{"uid":9},"medal_name":"牌"}}"#.as_bytes();
        assert!(parse_anchor_fan_medal_name(mismatch, 7).is_err());
        let blank = br#"{"code":0,"data":{"info":{"uid":7},"medal_name":"  "}}"#;
        assert_eq!(parse_anchor_fan_medal_name(blank, 7).expect("blank"), None);
    }
}
