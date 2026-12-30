# Impact List Data Structure

This directory contains all the data for the Impact List application in a maintainable format using markdown files with YAML frontmatter.

## Directory Structure

- `/categories/`: Contains one file per effectiveness cause area with its name and effects configuration
- `/donors/`: Contains one file per donor with their information
- `/recipients/`: Contains one file per recipient organization with their information and category allocations
- `/donations/`: Contains files that list donation events, typically organized by donor name, though any donation can appear in any file
- `/assumptions/`: Contains one file per global assumption with its written justification (rendered on /assumption/:id pages)
- `/assumptions/profiles/`: Curated assumption profiles (named bundles of overrides users can load; strictly validated at build time)
- `globalParameters.md`: Contains global simulation parameters

## File Formats

### Global Parameters

The `globalParameters.md` file contains system-wide simulation parameters:

```yaml
---
discountRate: 0.00
populationGrowthRate: 0.003
timeLimit: 100 # time after which we don't consider effects on the future
populationLimit: 1.25 # as a multiple of today's population
currentPopulation: 8_300_000_000
yearsPerLife: 80
---
```

### Categories

Each category file (e.g., `global_health.md`) defines how donations to that category affect lives saved. Categories use an effects-based system that models impact over time.

There are two types of effects:

#### Standard Effects (for health/development interventions):

```yaml
---
id: global-health
name: 'Global Health'
effects:
  - effectId: standard
    startTime: 1
    windowLength: 40
    costPerQALY: 62.5
---
```

Parameters for standard effects:

- `effectId`: Unique identifier for the effect
- `startTime`: Years from donation until effect begins
- `windowLength`: Duration of the effect in years
- `costPerQALY`: Cost per Quality-Adjusted Life Year
- `validTimeInterval`: [start_year, end_year] when this effect applies (optional -- omit for unbounded)

#### Population-level Effects (for existential/catastrophic risks):

```yaml
---
id: ai-risk
name: 'AI Existential Risk'
effects:
  - effectId: population-early
    startTime: 50
    windowLength: 1_000_000_000_000
    costPerMicroprobability: 800_000
    populationFractionAffected: 1.0
    qalyImprovementPerYear: 1.0
    validTimeInterval: [null, 2012]
  - effectId: population-medium
    startTime: 30
    windowLength: 1_000_000_000_000
    costPerMicroprobability: 400_000
    populationFractionAffected: 1.0
    qalyImprovementPerYear: 1.0
    validTimeInterval: [2013, 2021]
  - effectId: population-late
    startTime: 10
    windowLength: 1_000_000_000_000
    costPerMicroprobability: 200_000
    populationFractionAffected: 1.0
    qalyImprovementPerYear: 1.0
    validTimeInterval: [2022, null]
---
```

Parameters for population-level effects:

- `effectId`: Unique identifier for the effect
- `startTime`: Years from donation until effect begins
- `windowLength`: Duration of the effect in years
- `costPerMicroprobability`: Cost per one-in-a-million chance reduction
- `populationFractionAffected`: Fraction of population affected (0-1)
- `qalyImprovementPerYear`: Quality of life improvement/harm per year. 1 is the difference between a normal life and being dead.
- `validTimeInterval`: [start_year, end_year] when this effect applies (optional -- omit for unbounded)

### Donors

Each donor file (e.g., `bill_gates.md`) contains donor information:

```yaml
---
id: 'bill-gates'
name: 'Bill Gates'
birthDate: 1955-10-28 # optional
netWorth: 108_000_000_000
about: 'Short one-paragraph bio shown in the About section on the donor page.'
totalDonated: 59_000_000_000 # optional, you usually don't want to add this but instead rely on the system to add up all their donations
---
```

### Recipients

Each recipient file (e.g., `against_malaria_foundation.md`) maps the organization to categories:

```yaml
---
id: against-malaria-foundation
name: 'Against Malaria Foundation'
categories:
  - id: global-health
    fraction: 1.0
---
```

For recipients with multiple categories:

```yaml
---
id: gates-foundation
name: 'Gates Foundation'
categories:
  - id: global-health
    fraction: 0.4
  - id: global-development
    fraction: 0.3
  - id: climate-change
    fraction: 0.07
  - id: education
    fraction: 0.08
  - id: pandemics
    fraction: 0.07
  - id: science-tech
    fraction: 0.05
  - id: human-rights
    fraction: 0.03
---
```

Recipients can override category effect parameters:

```yaml
---
id: internet-archive
name: 'Internet Archive'
categories:
  - id: science-tech
    fraction: 1
    effects:
      - effectId: standard
        overrides:
          costPerQALY: 750
---
```

Recipients can also apply multipliers to category effects:

```yaml
---
id: example-recipient
name: 'Example Recipient'
categories:
  - id: education
    fraction: 1
    effects:
      - effectId: standard
        multipliers:
          costPerQALY: 0.1 # 10x more effective than category default
---
```

Note: Some recipients can have negative cost per life values (in `ai-capabilities` category), meaning donations to them may increase existential risk.

### Foundation allocations

Count deposits once. Apply historical percentages to undeployed assets only when recurring programs, a continuing mandate or similarly strong evidence support the allocation. Several installments of one project do not establish a continuing program. Use a fixed `amount` for a documented project and assign unallocated funds to `other` with `fraction: remainder`. Explain the evidence, the period covered, the source of the denominator and any inference in the recipient file. Revisit highly influential categories even when their dollar share is small.

Check the stated use of each grant against the cause page’s inclusion and exclusion criteria. Emergency outbreak response belongs in Disaster Relief. The Pandemics estimate requires evidence of work that reduces catastrophic risk. Animal Welfare assumes scalable farm-animal interventions and excludes zoos and routine veterinary care. A grant for a multidisciplinary computing building needs separate evidence to assign any specific share to AGI Development. For a mixed use with no suitable estimate, explain the uncertainty and use Other until a better estimate is available.

Use the cause default for a foundation’s allocation unless **the entire allocation for that cause went to one organization with its own estimate**. In that case, copy the organization’s cost into the fund’s recipient override and cite the grant in the write-up. For example, the Musk Foundation’s AI risk allocation went entirely to the Future of Life Institute. Its education funding went to several organizations, so it follows the Education default.

```yaml
categories:
  - id: ai-risk
    amount: 4_000_000
    effects:
      - effectId: population
        overrides:
          costPerMicroprobability: 2_400_000
  - id: education
    fraction: 0.5
  - id: other
    fraction: remainder
```

The generator divides fixed amounts by all credited contributions to the fund, including lifetime records of historical donors. It assigns each donor and transfer date a proportional share. Grant schedules inform how the money is used and never create additional donation rows. The annual impact calculation still uses the donor’s transfer year. For a sample larger than the tracked principal, document the attributable share and cap it at the observed grant.

A copied cost stays fixed when a reader edits the cause or the grantee. Readers can edit the foundation’s cost separately. Recheck [copied costs](../docs/FoundationAudit-2026-12-30.md#foundation-costs) when the grant mix or grantee estimate changes. Recipients with their own estimates retain their pages and remain editable in the calculator without a direct gift.

### Donations

Each file in the donations directory (typically named after a donor, like `bill_gates.md`) contains multiple donation events:

```yaml
---
donations:
  - date: 1991-10-07
    recipient: university-of-washington-research
    amount: 12_000_000
    credit:
      bill-gates: 1.0
    source: 'https://www.washington.edu/news/1991/10/07/bill-gates-gives-uw-12-million-to-create-biotech-department/'
    notes: 'Initial endowment' # Optional

  - date: 1995-01-01
    recipient: university-of-washington
    amount: 10_000_000
    credit:
      bill-gates: 0.5
      melinda-gates: 0.5
    source: 'https://www.washington.edu/news/1999/10/28/uw-awarded-10-million-from-bill-and-melinda-gates-foundation/'
---
```

We also support joint donations from multiple people. For instance:

```yaml
# In larry_page.md (a joint donation lives in exactly ONE file — see below)
---
donations:
  - date: 2014-11-10
    recipient: ebola-relief-efforts
    amount: 45_000_000
    credit:
      larry-page: 0.33
      mark-zuckerberg: 0.67
    source: 'https://philanthropynewsdigest.org/news/google-larry-page-pledge-30-million-for-ebola-relief-efforts'
    notes: 'Joint tech sector response to Ebola crisis'
---
```

### Evidence for donor credit

Count each gift once, when the donor transfers assets to charity. Use later grants from a foundation or donor-advised fund to estimate its category mix. Do not count those grants again as personal gifts.

An institution’s contribution revenue alone cannot establish who gave the money. Check contributor schedules, gift filings, donor records or recipient confirmations for evidence linking the amount to the donor. Before attributing an annual balance, reconcile itemized transfers, grants from other charities, estate gifts and pledges recorded as receivables. When the contributor remains unclear, leave the balance out of the total and record the evidence needed to revisit it in a YAML comment.

For a household estimate, identify the evidence for both the giver and the amount in `notes`. A foundation’s name, a board seat or another year’s Schedule B alone cannot establish either for the year under review. Apply the same rule to small receipts.

- Prefer the relevant year’s Schedule B or equivalent records. Use Part I to identify each contributor and Part II to date and value noncash gifts. Count the same gift only once. The [IRS bulk XML archives](https://www.irs.gov/charities-non-profits/form-990-series-downloads) may contain contributor schedules omitted from a filing summary. Search by the year the return was filed.
- When the evidence identifies one spouse as the legal donor, explain any shared credit. For example, the [Marcus Foundation](https://marcusfoundation.org/about-the-marcus-foundation/) attributes lifetime giving to both founders. We estimate Billi’s share at half of their lifetime gifts and exclude Bernard’s estate. Other relatives’ gifts need their own attribution.
- If independent reporting links a cumulative amount to a household, annual receipts can estimate its timing within the covered period. Label the estimate and deduct gross receipts when computing the unitemized balance so that excluded gifts cannot reappear in it. A later year requires fresh evidence.
- When a household’s private fund deposits are unobservable, a documented distribution for a project independently linked to that household can estimate an earlier deposit. State what links the project to the donor, the uncertainty about ownership and how overlap was removed. Never use an identified transfer between charities to increase credit for deposits already counted.

Use the transaction date when known. For annual totals, explain what the date represents in `notes`. When a dated gift can be identified within a total, deduct its value from the aggregate before adding the separate entry.

### Entry validation

Rules for donation entries (the data generation script enforces all of these and fails the build on violations):

- **Every donation event must be recorded exactly once across all files.** The `credit` map — not the file the donation lives in — determines who gets credit, so never copy a donation into a second donor's file. The build fails on exact duplicates (same recipient, date, amount, credit, and notes), and also when two entries match on recipient, date, and amount but disagree on credit — that usually means the same event was recorded once per donor and must be merged into a single entry whose `credit` map covers all donors. If two genuinely separate donations happen to look identical, give each a distinct `notes` field explaining the difference.
- For maintainability, put a donation from person X in person X's file. Put joint donations in the file of whichever donor is most associated with the gift (or in `multiple_donors.md`, the parking lot for joint donations that haven't been attributed yet) — but only in one place.
- `date` must be written as `YYYY-MM-DD` and be a real calendar date.
- `amount` must be a positive number.
- `credit` is required and its values must sum to 1 (how 100% of the donation is attributed across donors).
- The only allowed fields are `date`, `recipient`, `amount`, `credit`, `source`, and `notes`.

## Historical donor profiles

For a deceased donor, add `deathDate: YYYY-MM-DD` to the donor file and keep the profile, lifetime ledger, portrait and credit in their usual locations. Check the biography and remove estate gifts. The historical profile uses current assumptions, stays out of rankings and does not contribute to live donation aggregates. Check dates against the donor’s lifetime, including approximate dates.

## Excluding a donor

To remove a donor from the site while keeping all of their data (e.g. pending an
inclusion-policy decision), step their files out of the loaders' `*.md` globs instead of
deleting anything:

1. Rename `content/donors/<name>.md` to `<name>.md.excluded`.
2. Rename `content/donations/<name>.md` to `<name>.md.excluded`.
3. Move their portrait from `public/images/people/small/<id>.jpeg` into
   `content/excluded/` — anything left under `public/` ships verbatim in the production
   build, so renaming there does NOT exclude a file from deployment.
4. Comment out their entry in `src/data/imageCredits.js`.

Leave recipient files in place. The generator retains recipients with a direct gift,
a historical gift or a specific effectiveness estimate.
Put a YAML `#` comment at the top of the excluded donor file listing the restore steps
(see `sam_bankman_fried.md.excluded` for the pattern). `src/data/excludedContent.test.js`
asserts that excluded donors stay out of the generated data.

## Saved settings and retired links

Run `npm run generate-data && node scripts/update-recipient-history.js` after adding or renaming recipients or changing their causes. Include the updated `src/data/recipientHistory.json` in the change. This catalog retains all published names and category associations. Keep old IDs and names reserved. The local test suite checks coverage. CI also rejects removal of previously recorded history. Removing a recipient from the live data automatically makes the old ID recognizable for saved settings, calculator entries and old links. Restore the same ID if the organization returns.

## Markdown Content

The markdown body below each file's frontmatter is the page's published write-up. A level-1 `# Internal Notes` heading and everything under it is stripped from published content. `{{VARIABLE}}` placeholders are substituted at build time (see `MARKDOWN_VARIABLES` in `scripts/generate-data-from-markdown.js`); an unknown or unreplaced token fails the build.

Two variables embed a page-specific pre-filled "submit feedback" button and therefore only work in category, recipient, and assumption files: `{{CONTRIBUTION_NOTE}}` (the standard closing note) and `{{PAGE_FEEDBACK_NOTE}}` (an italic "If you think anything on this page is wrong…" note). The generator automatically inserts `{{PAGE_FEEDBACK_NOTE}}` at the top of every justification with authored content, below its leading heading; bodies made only of headings and full-line boilerplate tokens are skipped. Hand-placing the token moves the note instead of doubling it.

## Data Generation

After updating these files, run the data generation script to create the JavaScript data file:

```bash
npm run generate-data
```

This will create/update `src/data/generatedData.js` with the compiled data from all markdown files.
