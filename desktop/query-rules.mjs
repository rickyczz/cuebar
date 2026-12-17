// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Vorssaint
// Ported to JS 2026-12-17 from URLCleaning.swift @ 72f0b57494a87af5ddb699ee44ff2af1a16697eb.
export const globalRules = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "utm_name",
  "utm_reader",
  "utm_viz_id",
  "utm_pubreferrer",
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "twclid",
  "ttclid",
  "li_fat_id",
  "mkt_tok",
  "_hsenc",
  "_hsmi",
  "__twitter_impression",
  "fb_action_ids",
  "fb_action_types",
  "fb_source",
  "mibextid"
];
export const hostRules = {
  "youtube.com": [
    "si",
    "pp",
    "feature",
    "kw"
  ],
  "youtu.be": [
    "si",
    "pp",
    "feature",
    "kw"
  ],
  "twitter.com": [
    "s",
    "t",
    "cn",
    "src",
    "refsrc",
    "ref_src",
    "ref_url"
  ],
  "x.com": [
    "s",
    "t",
    "cn",
    "src",
    "refsrc",
    "ref_src",
    "ref_url"
  ],
  "instagram.com": [
    "igsh"
  ],
  "spotify.com": [
    "si"
  ],
  "reddit.com": [
    "correlation_id",
    "ref_campaign",
    "ref_source",
    "rdt",
    "share_id",
    "_branch_match_id",
    "$deep_link",
    "$3p",
    "$original_url"
  ],
  "tiktok.com": [
    "u_code",
    "preview_pb",
    "_d",
    "_t",
    "_r",
    "timestamp",
    "user_id",
    "share_app_name",
    "share_iid"
  ],
  "bilibili.com": [
    "spm_id_from",
    "from_spmid",
    "from_source",
    "share_source",
    "share_from",
    "share_medium",
    "share_plat",
    "share_tag",
    "share_session_id",
    "msource",
    "refer_from",
    "seid",
    "unique_k",
    "vd_source",
    "plat_id",
    "buvid",
    "bbid",
    "up_id",
    "is_story_h5",
    "timestamp",
    "ts",
    "visit_id",
    "session_id",
    "broadcast_type",
    "is_room_feed"
  ],
  "xiaohongshu.com": [
    "xhsshare",
    "author_share",
    "xsec_source",
    "share_from_user_hidden",
    "shareredid",
    "share_id",
    "exsource",
    "app_version",
    "app_platform",
    "apptime",
    "appuid"
  ]
};
