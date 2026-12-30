# Foundation allocation audit

**30 December 2026** · [Donation review](DonationResearch-2026-12-23.md) · [Model rules](../content/README.md#foundation-allocations)

The December refresh moved many gifts from individual programs to the foundations that received the money. This audit compares the initial refresh before the foundation audit with the revised defaults. The comparison holds donor eligibility fixed at 75 people. The figures are modeled lives saved, rounded independently. Rank also changes for some people whose own estimate stayed constant.

## What moved

| Donor | Initial rank | Revised rank | Initial estimate | Revised estimate |
|---|---:|---:|---:|---:|
| Dustin Moskovitz | 1 | 1 | 4,523,386 | 4,523,901 |
| Bill Gates | 2 | 2 | 4,466,755 | 4,466,755 |
| Cari Tuna | 3 | 3 | 4,450,629 | 4,451,144 |
| Melinda French Gates | 5 | 5 | 2,007,591 | 2,007,591 |
| Vitalik Buterin | 6 | 6 | 1,912,457 | 1,911,642 |
| Elon Musk | 15 | 24 | 213,358 | 40,275 |
| Jack Dorsey | 17 | 61 | 154,576 | 1,452 |
| Stephen Schwarzman | 18 | 73 | 132,049 | 313 |
| Jeff Bezos | 24 | 21 | 52,656 | 52,713 |
| Mark Zuckerberg | 27 | 25 | 39,141 | 35,887 |
| Peter Thiel | 35 | 34 | 13,970 | 12,246 |
| John Doerr | 36 | 33 | 13,796 | 13,796 |
| Lisbet Rausing | 40 | 38 | 7,894 | 7,894 |
| Larry Page | 43 | 41 | 7,278 | 7,273 |
| John Paulson | 46 | 49 | 6,005 | 3,478 |

The model previously attributed $22.64 million to AI risk at the Texas Musk Foundation. The revised model assigns $4 million to the Future of Life Institute and applies its estimate, which is half as effective per dollar as the cause baseline. That change alone removes about 148,696 modeled lives saved. Applying the same principle to carbon removal removes another 11,562. Other changes include the California foundation, population research and the offsetting balance in Other. Donor credit remains $9,968,916,895.

The only change in recorded giving is for Jeff Bezos. The [Earth Fund proxy](../content/donations/jeff_bezos.md) rises from $2.08 billion to $2.36 billion after deducting only identified gifts and rounding down in $10 million increments. We omit a separate $277,272,731 transfer to unnamed organizations that could overlap the proxy. Net change is +$2,727,269. There is no new climate recipient. The [Dell overlap assumption](../content/recipients/dell_family_donor_advised_funds.md) is unchanged.

## Follow-up on cause assignments

Immediately before the cause corrections, Dorsey ranked 16th with 154,615 modeled lives saved, Schwarzman 17th with 127,921 and Buterin 6th with 1,912,457. Their recorded donations are unchanged. The cause corrections moved the first two below Musk, raising him from 26th to 24th. The subsequent change to education costs kept him in 24th.

### Start Small

I classified [387 disbursements](recipients/startsmall_daf/Grants-2020-2023.csv) by their main use. They reconcile to the [source sheet](https://docs.google.com/spreadsheets/d/1-eGxq2mMoEGwgSpNVL5j2sa6ToojZUZ-Zun8h2oBAR4/edit#gid=17278742) total of $634,681,561. The [recipient file](../content/recipients/startsmall_daf.md) explains the $500,000 difference from the [tracker copy](https://startsmall.llc/) and the estimated classifications. Each grant keeps its dollar value. The $88,560,677 balance of the recorded deposit remains in Other.

- **Resolve to Save Lives** received $38M in 2020 for tracing and response and $50M in 2022–23 for mixed response and health-system work in Africa. The first two grants use Disaster Relief. The later pair uses Other because the budget split is unknown. CZI’s general support for the organization does not establish the impact of these restricted grants. The [Global Health estimate](../content/categories/global_health.md) excludes diffuse health-system strengthening. Applying that estimate to the later $50M would raise Dorsey’s score from 1,452 to 7,396. Applying it to all $88M would give 11,801.
- **Other grants** include $30M for CORE’s response and $10M for [Indiana University’s immunity study](https://news.iu.edu/live/news/27310-nationwide-study-into-covid-19-infection). The former uses Disaster Relief and the latter Health / Medicine. US income pilots and related policy research do not meet the [extreme-poverty benchmark](../content/categories/global_development.md). The $45M for Clara Lionel Foundation resilience work has no identifiable emissions reduction budget. These choices explain why changing the 40% pandemic allocation alone would give a higher estimate.

### Veterinary care, zoos and computing

The [Animal Welfare model](../content/categories/animal_welfare.md) depends on the scale of farm-animal campaigns. The $25.1M for the Animal Medical Center and $150,000 for [Khao Kheow Open Zoo](../content/recipients/khao_kheow_open_zoo.md) use Other. The same correction applies to rescue and guide-dog programs in the inactive [Billi Marcus Foundation record](../content/recipients/billi_marcus_foundation.md). That file has no current donor credits.

Changing just the veterinary grants would leave Schwarzman at −8,488 modeled lives. The old model put a quarter of deposits, about $129.3M, in AGI Development. The [grant records and MIT building directory](../content/recipients/stephen_a_schwarzman_foundation.md) support about $177.2M for a mixed computing college and building, with no separate figure for capability research. I used Science and Tech, following the treatment of mixed research at CZI’s Kempner Institute. This is a consequential judgment. Shifting just $4.6M of the MIT total to AGI Development would bring Schwarzman’s estimate to roughly zero. Shifting 10% would put it at −893. These scenarios hold all other revised assumptions fixed.

## Scope and method

I screened all 333 staged recipients for links to the six pre-refresh recipient-specific estimates, including grant notes, the donor ledgers and the CZI grant export. For all 110 recipients with multiple causes I calculated dollars and impact by cause, then examined the evidence behind allocations with material impact or identifiable projects. This is a review of the model and its underlying evidence. It does not reconstruct every grant schedule or establish the ultimate beneficiaries of undisclosed funds.

For each fund, sum the credited dollars across deposits. For a documented project divide the fixed amount by that sum. For an ongoing program retain a share where there is evidence of continuing work. Use the original contribution date for valuation. This preserves the dollar total even with joint gifts. It approximates the timing and attribution of downstream spending.

### Foundation costs

Use the cause default for a foundation’s grants unless one organization with its own estimate received the entire amount allocated to that cause.

Both Musk foundations allocated their entire AI risk budgets to the [Future of Life Institute](../content/recipients/future_of_life_institute.md) (FLI). The Texas foundation allocated $4 million and the original foundation $3.5 million. Both use FLI’s estimate of $2.4 million per microprobability of catastrophe averted. Using the $1.2 million cause default instead would raise Musk’s estimate from 40,275 to 67,124 modeled lives and his rank from 24th to 19th.

We tested fixed costs that combined individual grants with the cause default for the rest of each budget. This prevented readers’ cost edits from reaching $10.68 billion of the $57.95 billion in Education donations from ranked donors (18.4%) and $242 million in Science and Tech (1.1%). With Education set to $1,000 per QALY, Musk’s estimate now rises to 108,079 modeled lives, compared with 40,375 under those fixed costs.

Removing the five education and two science costs preserves all 75 default overall ranks. The largest change in the default estimate is about 61 modeled lives for Bill Gates. Results can differ when readers filter by cause or choose another profile. Thiel moves from 44th to 54th in Education. He and Shiv Nadar swap 63rd and 64th overall under the AI X-Risk Skeptic and Animal Welfarist + AI X-Risk Skeptic profiles.

Grantee edits do not propagate to foundations. See [Known issues](KnownIssues.md) for the limitations of this approach.

### Project amounts and recipient-specific estimates

| Fund | Treatment and evidence |
|---|---|
| [Texas Musk Foundation](../content/recipients/musk_foundation.md) | Limit FLI to $4M, XPRIZE to $117.45M and the Texas population research grant to $10M. Include the $5M Khan Academy grant in Education. The [2020 return](https://furp.org/filing/4252992) predates the 2021–25 spending sample. |
| [Original Musk Foundation](../content/recipients/musk_foundation_california.md) | Use $3.5M for FLI and $10M for OpenAI through YC.org. Avoid rounding the grant values into permanent portfolio percentages. |
| [Good Ventures](../content/recipients/good_ventures.md) | The [2017 OpenAI grant](https://coefficientgiving.org/funds/navigating-transformative-ai/?grant_year=2017) stays at $30M, down from $45.2M implied by the old share. The negative effect of AI development explains why this change alone would increase the estimate. The [2015 FLI grant](https://www.givewell.org/files/metrics/GiveWell_Metrics_Report_2015.pdf#page=5) of $1.186M accounts for about 0.2% of a $602.6M AI risk program with multiple grantees. The whole program uses the AI risk default. |
| [Thiel Foundation](../content/recipients/thiel_foundation.md) | The $23.67M for the Fellowship is part of the estimated $28.4M Education allocation. Fix the older Singularity Institute and MIRI gifts at $1.654M and use the identified amounts for Africa Fighting Malaria, New Venture Fund and Leverage Research. |
| [Chan Zuckerberg Initiative](../content/recipients/chan_zuckerberg_initiative.md) | Two [surveillance grants](recipients/chan_zuckerberg_initiative/Grants-2017-2025.csv) total $2,501,909. The previous rounded percentage applied to deposits implied $8.94M. Four consecutive years of Resolve to Save Lives grants support keeping a broader global health share. |
| [Chan Zuckerberg donor-advised fund](../content/recipients/chan_zuckerberg_donor_advised_fund.md) | Keep the five separately estimated uses fixed at a combined $1,167,676,850. Future deposits flow to Other until traced. |
| [Start Small](../content/recipients/startsmall_daf.md) | Use the disbursements above, including $5M for Khan Academy in Education and $1M for the Internet Archive in Science and Tech. |
| [Paulson Family Foundation](../content/recipients/paulson_family_foundation.md) | Use the hospital operator’s $22M for Guayaquil and the documented $356.25M Harvard stream. The two projects previously stood in for 62% of $2.09B in contributions. |
| [Schwarzman Foundation](../content/recipients/stephen_a_schwarzman_foundation.md) | Use $177.2M for the computing college and include the $25.1M in veterinary grants within Other. See the sensitivity to the MIT classification above. |
| [Page Memorial Foundation](../content/recipients/carl_victor_page_memorial_foundation.md) | Hold the RF Catalytic Capital project at $15M. Most grants flow to opaque sponsors and stay in Other. |
| [Arcadia](../content/recipients/arcadia_fund.md) | Six distinct Internet Archive projects in the [award register](https://arcadiafund.org.uk/grants-awarded/p10) total $5,553,300. These cover $250,000 in 2011, $50,000 in 2017, $2M and $1,003,300 in 2018, $2M in 2019 and $250,000 in 2022. |
| [Gates Foundation](../content/recipients/gates_foundation.md) | Include roughly $22.1M in reported Khan Academy grants within Education. The pooled endowment includes historical funding from Buffett. |
| [Benificus](../content/recipients/benificus_foundation.md) | The grant sample is much larger than the tracked deposits. The sample includes $9.5M for Khan Academy out of $406.1M paid. Its education share is an uncertain proxy for the earlier deposits. |

### Unresolved exposures

- **Schmidt and Hoffman.** The 5% AI-risk share at the [Schmidt strategic fund](../content/recipients/eric_and_wendy_schmidt_fund_for_strategic_innovation.md) and 3% at [Aphorism](../content/recipients/aphorism_foundation.md) contribute roughly 840,000 and 217,000 modeled lives respectively. Neither file gives a grant-level derivation. [Schmidt Sciences’ safety program](https://www.schmidtsciences.org/new-10-million-ai-safety-science-program-launched-for-foundational-research/) supports the existence of safety research, but does not establish this vehicle’s share. [Hoffman’s ledger](../content/donations/reid_hoffman.md) also distinguishes Stanford awards from actual foundation payments. I left these assumptions unchanged and would prioritize verifying them. There is no identified one-off grant from which to derive a defensible cap.
- **Portfolio estimates.** Good Ventures, [Astera](../content/recipients/astera_institute.md), [Good Forever](../content/recipients/good_forever_foundation.md) and [Borgeson’s funds](../content/recipients/blake_borgeson_dafs.md) have evidence of continuing programs. The precise percentages remain estimates. The [Navigation Fund](https://www.navigation.org/about) has a particularly influential animal welfare share. Its exact split also needs a documented denominator. A program budget or a multiyear commitment alone does not establish paid grants.
- **Matching limits.** The [Slim foundation](../content/recipients/fundacion_carlos_slim.md) mentions a Khan Academy partnership without a separable dollar value. I found no actionable match for the Charter Cities Institute or ALLFED in the reviewed portfolio records. Direct records for these recipients remain in place. Grant recommendations, affiliates and partners can have different legal payers.
- **Timing.** The model spreads a grant across deposits by value. It does not infer which deposited securities paid for an individual grant. An explicitly restricted contribution could justify a future transaction-level treatment.
