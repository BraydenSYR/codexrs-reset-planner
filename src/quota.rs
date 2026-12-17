use std::{ops::RangeInclusive, time::Duration};

use gateway_plugin_sdk::{
    call::data::{QuotaDetails, QuotaFactsQuery, QuotaWindowDetails},
    client::HostClient,
};
use serde_json::{Value, json};

use tokio::time::timeout;

use crate::management::budget;

const WEEKLY: RangeInclusive<u64> = 574_560..=635_040;
const SHORT: RangeInclusive<u64> = 17_100..=18_900;

fn seconds(ms: Option<i64>) -> Option<i64> {
    ms.map(|value| value / 1000)
        .filter(|value| (1..=253_402_300_799).contains(value))
}

pub async fn details(host: &HostClient, id: &str) -> Option<QuotaDetails> {
    let query = QuotaFactsQuery {
        account_id: id.to_owned(),
    };
    timeout(
        budget(host).min(Duration::from_secs(4)),
        host.quota_details(query),
    )
    .await
    .ok()?
    .ok()
    .filter(|data| data.schema_version == 1 && data.account_id == id)
}

fn select(details: &QuotaDetails, range: RangeInclusive<u64>) -> Option<&QuotaWindowDetails> {
    let mut matches = details.windows.iter().filter(|window| {
        window
            .limit_id
            .as_deref()
            .is_some_and(|id| id.trim().eq_ignore_ascii_case("codex"))
            && window
                .window_seconds
                .is_some_and(|seconds| range.contains(&seconds))
    });
    let window = matches.next()?;
    if matches.next().is_some()
        || window.key.trim().is_empty()
        || window.key.len() > 256
        || window.key.contains('@')
        || window.key.chars().any(char::is_control)
    {
        return None;
    }
    Some(window)
}

pub fn snapshot(
    details: Option<&QuotaDetails>,
    as_of: i64,
    issues: &mut Vec<String>,
) -> Option<Value> {
    let Some(details) = details else {
        issues.push("无法读取宿主额度快照".into());
        return None;
    };
    let observed = seconds(details.observed_at_ms);
    let mut view = |range, name: &str| {
        let Some(window) = select(details, range) else {
            issues.push(format!("{name}额度窗口缺失或不唯一"));
            return None;
        };
        let period = window.window_seconds?;
        let reset = seconds(window.reset_at_ms);
        let stale = observed.is_none_or(|at| at > as_of || as_of - at >= period as i64)
            || reset.is_none_or(|at| at <= as_of);
        Some(json!({"period": period, "reset": reset, "stale": stale}))
    };
    let weekly = view(WEEKLY, "周");
    let short = view(SHORT, "短时");
    if observed.is_none() && weekly.is_none() && short.is_none() {
        return None;
    }
    Some(json!({"observed": observed, "weekly": weekly, "short": short}))
}
