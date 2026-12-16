# Fault Line source review

14 December 2026 · 32 feeds · 30 publishers or agencies · U.S. operator perspective

This working inventory records what could be verified from published terms. It is not a legal opinion. No separate signed licenses were supplied. A hold means permission for this use has not been established. It does not mean every possible use is unlawful. Check the actual rights holder, territory, use and current terms before approving a source.

## Where the material goes

- The 11 public feeds also enter the private monitor. The public API returns selected titles, attribution, links, dates, identifiers and derived classifications or locations. Summaries inform geolocation. Article bodies and photos were absent from the inspected API response.
- The public API contained 36 records at inspection, including 11 Guardian, five Al Jazeera and three BleepingComputer records. The separate 35-record startup file contained 10, seven and three respectively. These counts refer to articles before grouping.
- The public build embeds headlines.json. Browser history can retain up to 3,000 entries across 45 days. A source suspension needs to cover API results, caches, the build snapshot, prior deployments and client history. Review repository history and retained copies separately before any deletion.
- Private collection retains article metadata for 30 days and writes local review files. The trial has its own SQLite file and HTML output. Review retention separately for those artifacts. Regional inputs use a separate database. Local storage and automated analysis may be restricted even when nothing is published.
- X was paused at inspection. Default output often includes the supplied title with attribution and no link. A source checkbox, a disclaimer or a rewritten headline cannot grant permission to access or process the feed.

## Public inputs

| Publisher | Feeds | Finding and recommended action |
|---|---:|---|
| [The Guardian](https://www.theguardian.com/help/terms-of-service) | 2 | Suspend automated use pending clearance. Terms expressly include RSS, restrict aggregation and automated extraction, and address database creation. The [open quotation license](https://www.theguardian.com/info/2022/nov/01/open-licence-terms) does not clearly authorize this pipeline. Contact licensing@theguardian.com. |
| [Al Jazeera](https://www.aljazeera.com/terms-and-conditions/) | 1 | Suspend automated use pending clearance. See sections 6–7 on personal use, automated access, mining and linking. |
| [BleepingComputer](https://www.bleepingcomputer.com/terms-of-use/) | 1 | Hold redistribution and review collection. Written permission is required for redistribution of proprietary content. Storage exception is limited to personal noncommercial use. |
| [BBC News](https://downloads.bbc.co.uk/usingthebbc/bbc_terms_of_use_19September2022english.pdf#page=20) | 2 | The 2022 terms distinguish personal and business RSS use. The former has feed integrity, branding, credit and hyperlink conditions. Business use requires permission. Verify current terms before relying on these. |
| [NPR](https://www.npr.org/about-npr/179876898/terms-of-use) | 1 | Current first-party text could not be verified directly. Older language limits feed permissions to personal or specified nonprofit uses. Confirm applicability to a branded news service. |
| [UN News](https://www.un.org/en/about-us/terms-of-use/) | 1 | General UN terms restrict redistribution and compilation. Check for a specific news-feed grant before using. |
| [France 24](https://www.france24.com/en/) | 1 | No current RSS redistribution permission verified. Seek terms from France Médias Monde. |
| [The Hacker News](https://thehackernews.com/) | 1 | Feed offered, rights reserved. No clear grant located for the current use. |
| [SecurityWeek](https://www.securityweek.com/) | 1 | Rights reserved. No clear grant located for the current use. |

## Five additional private trial inputs

| Source | Scope to verify before enabling public use |
|---|---|
| [USGS](https://www.usgs.gov/faqs/are-usgs-reportspublications-copyrighted) | Favor USGS-produced observations, credit USGS and exclude third-party materials. Verify provenance for partner networks. |
| [GDACS](https://www.gdacs.org/) | Check the specific item. For covered EU-owned material apply [CC BY 4.0](https://commission.europa.eu/legal-notice_en), credit GDACS, identify modifications and link the license. Do not assume partner products share the grant. |
| [CISA](https://www.cisa.gov/cybersecurity-advisories) | Prefer facts from verified federal-authored material. Confirm provenance and any third-party or joint advisory conditions. No blanket feed grant verified. |
| [UK FCDO](https://www.gov.uk/help/terms-conditions) | Check each item for [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) coverage, use required attribution, link the license and exclude third-party rights. |
| [CNA](https://www.channelnewsasia.com/rss/rssterms) | Personal noncommercial restrictions, direct-link conditions and redistribution limits. Keep out of the public site and X pending permission. Review monitoring use as well. |

## Sixteen regional feeds

These are review-only. Do not infer that private ingestion for a publishing operation is covered by a personal-use exception.

| Publisher | Finding |
|---|---|
| [Premium Times](https://www.premiumtimesng.com/terms-and-conditions) | Personal noncommercial limits. Obtain consent for broader use. |
| [Times of Israel](https://www.timesofisrael.com/terms/) | Restricted storage, syndication by request and additional wire-service restrictions. |
| [Dawn](https://www.dawn.com/terms/) | Personal noncommercial limits. Written permission for other reuse. |
| [Kyiv Post](https://www.kyivpost.com/pages/terms-and-conditions) | Specific linked-extract conditions. No blanket authorization for automated storage or link-free posts established. |
| [Kyiv Independent](https://kyivindependent.com/assets/files/Syndication_and_Content_Licensing_from_The_Kyiv_Independent.pdf) | Recurring syndication inquiries go to partnerships@kyivindependent.com. |
| The Moscow Times, Middle East Eye, Buenos Aires Herald, The Hindu, Hong Kong Free Press, Japan Times, MercoPress, Rappler, The New Arab, RNZ Pacific, Bangkok Post | No applicable permission verified in this review. Several terms pages were inaccessible. Obtain authoritative terms or written permission for each before expanding use. |

## Approval checklist

Record each of these separately for each feed. Keep the evidence URL, dated terms or written grant, contact, expiration and any costs.

1. Automated retrieval, allowed frequency, parsing and classification.
2. Retention, offline reports, searchable archives and deletion requirements.
3. Public website display, exposed JSON endpoint, caching and commercial use.
4. [Automated X posts](https://help.x.com/en/rules-and-policies/x-automation), including whether exact titles, adapted wording, attribution and direct links are permitted.
5. Wire copy, partner content, logos, photos and other exclusions. Confirm the publisher can grant the rights requested.

## Permission request draft

Fault Line operates a news monitor at https://www.faultlineosint.org. May we automatically poll your RSS feed using its stated refresh interval, classify and group items, and retain headline and link metadata locally for 30 days? We would also like to display attributed headlines and direct article links on a public map and JSON endpoint, including a startup snapshot and up to 45 days of browser history. Separately, may we publish automated text updates on @faultlineosint using your headlines or short original factual summaries? Please specify which uses are allowed, any mandatory links or wording, exclusions for syndicated content, commercial-use restrictions, retention requirements and fees. We do not intend to reproduce article bodies or photographs.
