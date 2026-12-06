---
name: brand-looks
description: Rough UI look of 87 well-known products (Linear, Stripe, Vercel, Notion, Spotify, Mobbin, Loops, Raycast, Supabase, …) as colour, radius and component notes. Use when the user wants an interface "like Linear / Stripe / Notion" or asks which product style fits. Read only the one reference file you need. Values are auto-extracted and often wrong: the measured czek-ai check at the top of each file wins.
license: MIT
metadata:
  author: ihlamury/design-skills, packaged and checked by czek-ai
---

# Brand looks (design-skills library)

87 products in `references/<slug>.md`. **Read only the file for the product the user named.**

## Trust level: inspiration, not a spec

The source tokens were scraped automatically from each site. czek-ai measured them (6. 12. 2026):
- the main text colour fails WCAG 4.5:1 on the page background in 51 of 86 brands, body text in 32 of 72,
- 86 of 87 say "MUST use Inter" (Stripe, Apple, Spotify, Airbnb do not use Inter),
- 85 of 87 say "MUST use 4px grid" and then list off-grid spacing,
- 12 have a page background that contradicts their own light/dark mode.

So:
1. Read the **czek-ai check** line at the top of the file first. It is measured and overrides the MUST rules below it.
2. Take from the file what is usually right: light vs dark, accent / focus colour, border radius scale, button variants, density.
3. Never copy a text colour that the check marks as failing. Keep the hue, change lightness until it passes 4.5:1 (3:1 for 24 px+ text).
4. Font: use the product's real font only if it is free (e.g. Inter for Linear); otherwise pick a pairing from `czek-fonts` with a similar feel. Czech pages need fonts with ěščřžýáíéůú.
5. It is a look, not the brand: do not copy logos, product names, illustrations or marketing text. Build the user's own product in that visual language.

## Products

| slug | product | mode |
|---|---|---|
| `airbnb` | Airbnb | light |
| `airtable` | Airtable | light |
| `amplitude` | Amplitude | light |
| `anthropic` | Anthropic | light |
| `apple` | Apple | light |
| `arc` | Arc | light |
| `ashby` | Ashby | dark |
| `awwwards` | Awwwards | light |
| `bear` | Bear | light |
| `beehiiv` | Beehiiv | light |
| `brex` | Brex | light |
| `cal` | Cal | light |
| `clerk` | Clerk | light |
| `coda` | Coda | light |
| `codeium` | Codeium | dark |
| `convertkit` | Convertkit | light |
| `convex` | Convex | dark |
| `copy-ai` | Copy Ai | light |
| `craft` | Craft | light |
| `deel` | Deel | light |
| `descript` | Descript | dark |
| `discord` | Discord | light |
| `dribbble` | Dribbble | light |
| `figma` | Figma | light |
| `framer` | Framer | dark |
| `front` | Front | light |
| `ghost` | Ghost | dark |
| `github` | GitHub | dark |
| `gumroad` | Gumroad | dark |
| `gusto` | Gusto | light |
| `hugging-face` | Hugging Face | dark |
| `intercom` | Intercom | light |
| `jasper` | Jasper | light |
| `lattice` | Lattice | light |
| `launchdarkly` | Launchdarkly | dark |
| `lemonsqueezy` | Lemonsqueezy | light |
| `linear` | Linear | dark |
| `liveblocks` | Liveblocks | dark |
| `loom` | Loom | light |
| `loops` | Loops | light |
| `mailchimp` | Mailchimp | light |
| `matter` | Matter | dark |
| `mem` | Mem | light |
| `mercury` | Mercury | light |
| `miro` | Miro | light |
| `mixpanel` | Mixpanel | light |
| `mobbin` | Mobbin | light |
| `monzo` | Monzo | light |
| `n26` | N26 | dark |
| `neon` | Neon | dark |
| `notion` | Notion | light |
| `obsidian` | Obsidian | dark |
| `openai` | OpenAI | light |
| `paddle` | Paddle | light |
| `pinterest` | Pinterest | light |
| `pitch` | Pitch | light |
| `plaid` | Plaid | dark |
| `planetscale` | Planetscale | dark |
| `posthog` | Posthog | dark |
| `railway` | Railway | dark |
| `ramp` | Ramp | light |
| `raycast` | Raycast | light |
| `readwise` | Readwise | light |
| `replit` | Replit | light |
| `resend` | Resend | dark |
| `retool` | Retool | light |
| `rippling` | Rippling | dark |
| `robinhood` | Robinhood | dark |
| `segment` | Segment | light |
| `shopify` | Shopify | light |
| `shortcut` | Shortcut | light |
| `slack` | Slack | light |
| `spotify` | Spotify | dark |
| `stripe` | Stripe | light |
| `substack` | Substack | light |
| `supabase` | Supabase | dark |
| `superhuman` | Superhuman | light |
| `things` | Things | light |
| `ticktick` | Ticktick | light |
| `tldraw` | Tldraw | light |
| `todoist` | Todoist | light |
| `upstash` | Upstash | light |
| `vercel` | Vercel | light |
| `warp` | Warp | light |
| `webflow` | Webflow | dark |
| `weights-biases` | Weights Biases | light |
| `wise` | Wise | light |
