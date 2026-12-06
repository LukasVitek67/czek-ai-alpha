---
name: designer-skills
description: Library of 106 design-process guides by Owl-Listener (UX research, personas, journeys, UX laws, form/onboarding/error design, colour and type systems, design systems, prototyping and testing, design ops). Use when the task needs one specific method ("affinity diagram", "Fitts's law", "onboarding", "design tokens", "usability test plan"). Read only the guide you need.
license: MIT
metadata:
  author: MC Dean (Owl-Listener/designer-skills), packaged by czek-ai
---

# Designer skills (library)

106 guides in `references/<group>/<name>/GUIDE.md`. **Open only the guide the task needs.** `INDEX.md` is the author's map by situation ("I'm starting from nothing", "people drop out partway through") and lists commonly confused pairs.

The five screen critiques (`critique-visual-hierarchy`, `-typography`, `-color`, `-composition`, `-affordance`) are separate czek-ai skills. Mentions of `/plugin:command` in the guides are Claude Code commands that do not exist here: follow the steps they describe instead.

| guide | group | what it is for |
|---|---|---|
| `design-critique` | design-ops | Facilitate a structured team critique — framing, feedback rules, and actionable outcomes. Use when running a session with people in the room |
| `design-debt-audit` | design-ops | Inventory and prioritise accumulated design inconsistencies across a product. Use when drift has built up over time. For token coverage spec |
| `design-impact-reporting` | design-ops | Communicate design's contribution to business and user outcomes in stakeholder language. Use when reporting results upward. For choosing the |
| `design-qa-checklist` | design-ops | Build a QA checklist for verifying that a build matches the design. Use at implementation review. For the spec engineers build from, use `ha |
| `design-review-process` | design-ops | Establish review gates — criteria, checkpoints, and approval flow. Use when work ships without consistent review. For running one individual |
| `design-sprint-plan` | design-ops | Plan and facilitate a design sprint from challenge framing through prototype testing. Use when compressing discovery into days. For ongoing  |
| `handoff-spec` | design-ops | Write the implementation handoff — measurements, behaviours, assets, states, and edge cases. Use when engineering picks up the work. For ver |
| `team-workflow` | design-ops | Design the team's operating rhythm — task management, collaboration rituals, and tooling. Use when the day-to-day cadence needs structure. F |
| `version-control-strategy` | design-ops | Define version control for design files, components, and libraries — branching, naming, and release. Use when file history is chaotic. For d |
| `affinity-diagram` | design-research | Cluster many qualitative data points into themes and insight statements. Use when synthesising across multiple sessions or sources. For a si |
| `behavioural-analytics` | design-research | Read funnels, retention curves, and event data as a designer — separating a design problem from a tracking artefact. Use when handed product |
| `card-sort-analysis` | design-research | Analyse open or closed card sort results into a proposed grouping and label set. Use after running a sort study. For turning that evidence i |
| `diary-study-plan` | design-research | Design a diary study — prompts, cadence, duration, participant criteria, and analysis frame. Use when behaviour unfolds over days or weeks.  |
| `empathy-map` | design-research | Build a Says, Thinks, Does, Feels map for one user or segment. Use when sharing user understanding quickly. For a composite archetype with g |
| `interview-script` | design-research | Write a structured interview guide — warm-up, core exploration, and wrap-up. Use before running interviews. For analysing what comes back, u |
| `jobs-to-be-done` | design-research | Map functional, emotional, and social jobs with outcome expectations. Use when reframing decisions around motivation rather than features. F |
| `journey-map` | design-research | Map one persona's end-to-end experience with stages, touchpoints, emotions, and pain points. Use when improving an existing experience. For  |
| `qual-quant-triangulation` | design-research | Reconcile what the numbers say with what users say, and design the study that settles it rather than restates it. Use when behavioural data  |
| `research-repository` | design-research | Build a repository that makes findings findable, reusable, and cumulative across teams. Use when the same research keeps getting redone. For |
| `summarize-interview` | design-research | Turn one interview transcript into themes, supporting quotes, and action items. Use immediately after a session. For synthesising many sessi |
| `survey-design` | design-research | Design unbiased survey instruments — question wording, scales, and sampling — to measure attitudes at scale. Use when you need quantitative  |
| `usability-test-plan` | design-research | Design a usability study — research questions, methodology, participant criteria, metrics, and facilitation guide. Use when planning the stu |
| `user-persona` | design-research | Build research-grounded personas with goals, frustrations, and behavioural patterns. Use when decisions need a consistent user reference. Fo |
| `accessibility-audit` | design-systems | Audit an existing interface against WCAG, producing findings with severity ratings and remediation steps. Use when you have a design or buil |
| `component-spec` | design-systems | Specify one component — props, states, variants, accessibility, and usage rules. Use when defining a library component. For the reusable doc |
| `design-system-governance` | design-systems | Define how the system evolves — contribution model, versioning, deprecation, and change management. Use when multiple teams contribute. For  |
| `design-token` | design-systems | Define and organise tokens for colour, spacing, type, and elevation with naming and usage rules. Use when establishing the token layer. For  |
| `documentation-template` | design-systems | Generate a reusable documentation scaffold for components, patterns, or guidelines. Use when standardising how the system is documented. For |
| `icon-system` | design-systems | Specify an icon system — grid, sizing, stroke weight, naming, categories, and implementation. Use when standardising iconography. For broade |
| `localization-design` | design-systems | Design for multiple languages, writing directions, and cultural contexts — text expansion, RTL mirroring, and locale formats. Use when shipp |
| `motion-system` | design-systems | Define motion tokens — durations, easing vocabulary, and reduced-motion handling — for consistency product-wide. Use when standardising moti |
| `naming-convention` | design-systems | Establish naming rules for components, tokens, and layers with patterns and worked examples. Use when names are inconsistent or being set. F |
| `pattern-library` | design-systems | Structure a pattern entry — problem context, solution, usage examples, and related patterns. Use when documenting a recurring solution rathe |
| `theming-system` | design-systems | Design theming architecture — brand variants, dark mode, and high-contrast — mapped through token layers. Use when one system must serve mul |
| `case-study` | designer-toolkit | Craft a portfolio case study with narrative arc, process evidence, and outcomes. Use when telling a project's story to an external audience. |
| `design-negotiation` | designer-toolkit | Advocate for design quality, scope, and timeline with partners and leadership using evidence and shared goals. Use in the conversation itsel |
| `design-rationale` | designer-toolkit | Write rationale connecting decisions to user needs, business goals, and principles. Use when a decision needs defending in writing. For a li |
| `design-system-adoption` | designer-toolkit | Create adoption strategy and enablement materials to drive design system usage. Use when the system exists but teams ignore it. For contribu |
| `design-token-audit` | designer-toolkit | Audit token usage across a product for coverage, drift, and hard-coded values. Use when tokens exist and you suspect they are being bypassed |
| `presentation-deck` | designer-toolkit | Structure a design presentation for a specific audience and decision. Use when presenting internally. For a portfolio narrative use `case-st |
| `ux-writing` | designer-toolkit | Write interface copy — microcopy, error messages, empty states, and CTAs. Use when the words are the deliverable. For content structure and  |
| `animation-principles` | interaction-design | Apply animation principles — easing, staging, follow-through — to one specific UI motion. Use when tuning how an animation feels. For produc |
| `conversational-ux` | interaction-design | Design voice and conversational interfaces — dialog flows, error recovery, and persona. Use when the interface speaks and listens rather tha |
| `doherty-threshold` | interaction-design | Apply the Doherty Threshold — keep system response under 400ms to preserve user flow. Use when diagnosing perceived slowness or setting a pe |
| `error-handling-ux` | interaction-design | Design error prevention, detection, and recovery across a product — message content, placement, and escape routes. Use when errors span mult |
| `feedback-patterns` | interaction-design | Design confirmations, status updates, and notifications that tell users an action registered. Use when the system must acknowledge success o |
| `fitts-law` | interaction-design | Apply Fitts's Law — target acquisition time depends on size and distance. Use when sizing and positioning controls, especially for touch. Fo |
| `form-design` | interaction-design | Design a form end to end — field order, grouping, validation, and completion. Use when the artifact is a form. For product-wide error strate |
| `gesture-patterns` | interaction-design | Design gesture interactions for touch and pointer — swipe, drag, long-press, and their discoverability. Use when input is gestural. For OS-s |
| `hicks-law` | interaction-design | Apply Hick's Law — decision time grows with the number of simultaneous choices. Use when a screen offers too many options at once. For how m |
| `interfaces-that-feel` | interaction-design | Apply an emotional resonance lens to a UI that is technically correct but flat, prescribing changes at the copy, motion, and interaction lay |
| `jakobs-law` | interaction-design | Apply Jakob's Law — users expect your product to work like the others they already use. Use when deciding whether to innovate on a familiar  |
| `loading-states` | interaction-design | Design waiting experiences — spinners, skeletons, optimistic updates, and progressive reveal. Use when content takes time to arrive. For the |
| `micro-interaction-spec` | interaction-design | Specify one micro-interaction completely — trigger, rules, feedback, loops, and modes. Use when handing a single interaction to engineering. |
| `millers-law` | interaction-design | Apply Miller's Law — chunk information into groups of about four to fit working memory. Use when grouping fields, menu items, or steps. For  |
| `navigation-patterns` | interaction-design | Select and design a navigation pattern — tabs, drawer, hierarchy, or hub — matched to product structure and user tasks. Use when choosing ho |
| `onboarding-design` | interaction-design | Design the first-run experience — activation path, progressive disclosure, and time to first value. Use for a user's very first session. For |
| `peak-end-rule` | interaction-design | Apply the Peak-End Rule — a flow is remembered by its most intense moment and its last. Use when designing completion, celebration, or cance |
| `search-ux` | interaction-design | Design search — query input, zero results, refinement, and result presentation. Use when users retrieve rather than browse. For browse struc |
| `serial-position-effect` | interaction-design | Apply the Serial Position Effect — first and last items in a sequence are recalled best. Use when ordering menus, lists, and steps. For emph |
| `state-machine` | interaction-design | Model component behaviour as explicit states, events, and transitions. Use when a component has many interacting states that must be exhaust |
| `teslers-law` | interaction-design | Apply Tesler's Law — every process has irreducible complexity that someone must absorb. Use when deciding whether the product or the user ca |
| `zeigarnik-effect` | interaction-design | Apply the Zeigarnik Effect — incomplete tasks stay mentally active. Use when designing progress indicators, saved drafts, and return hooks.  |
| `a-b-test-design` | prototyping-testing | Design an A/B experiment — hypothesis, variants, primary metric, and sample size. Use when a change can be measured quantitatively at scale. |
| `accessibility-test-plan` | prototyping-testing | Plan accessibility testing — assistive technologies, participant criteria, WCAG coverage, and session protocol. Use when scheduling testing  |
| `click-test-plan` | prototyping-testing | Design first-click and click tests for findability and navigation. Use when testing whether people can locate something. For full task-based |
| `concept-selection` | prototyping-testing | Choose between competing concepts against criteria fixed in advance, and record what each rejected concept was testing. Use when several dir |
| `heuristic-evaluation` | prototyping-testing | Run an expert review against Nielsen's heuristics and domain criteria, with severity ratings. Use when you need findings without recruiting  |
| `parallel-concepts` | prototyping-testing | Build several genuinely different solutions to the same problem at once, spread across what the user does rather than how it looks. Use when |
| `prototype-strategy` | prototyping-testing | Choose prototype fidelity and method to match the design question and the decision at stake. Use before building a prototype. For what to te |
| `test-scenario` | prototyping-testing | Write realistic usability task scenarios with success criteria and facilitation notes. Use when you have a study and need the tasks. For the |
| `user-flow-diagram` | prototyping-testing | Diagram screen-level paths, decision points, and branch logic. Use when specifying how a feature is traversed. For the emotional end-to-end  |
| `wireframe-spec` | prototyping-testing | Specify wireframe layout — content priority, component placement, and annotation. Use when defining structure before visual design. For grid |
| `aesthetic-usability` | ui-design | Apply the Aesthetic-Usability Effect — polished, consistent interfaces are perceived as more usable and forgive minor friction. Use when jus |
| `color-system` | ui-design | Build a product colour system — tonal scales, semantic roles, and contrast compliance. Use when defining or rebuilding colour from scratch.  |
| `dark-mode-design` | ui-design | Adapt an existing palette to dark mode — surface elevation, contrast rebalancing, and desaturation rules. Use when you already have a light  |
| `data-visualization` | ui-design | Select chart types and design data encodings — marks, axes, labels, and accessible chart styling. Use when presenting data graphically. Owns |
| `illustration-style` | ui-design | Define an illustration style guide — visual language, colour usage, and application rules. Use when commissioning or standardising illustrat |
| `law-of-closure` | ui-design | Apply the Law of Closure — the eye completes implied shapes from partial forms. Use when reducing visual weight by dropping borders or letti |
| `law-of-common-region` | ui-design | Apply the Law of Common Region — a shared container, background, or border groups elements regardless of spacing. Use when grouping must sur |
| `law-of-continuity` | ui-design | Apply the Law of Continuity — the eye follows alignment and unbroken paths. Use when sequencing steps, aligning content, or designing carous |
| `law-of-figure-ground` | ui-design | Apply the Law of Figure-Ground — establish which layer is foreground and actionable versus background. Use when designing modals, overlays,  |
| `law-of-proximity` | ui-design | Apply the Law of Proximity — spatial closeness groups elements more strongly than any other cue. Use when spacing alone must carry grouping. |
| `law-of-similarity` | ui-design | Apply the Law of Similarity — shared colour, shape, or size signals that elements belong to one category. Use when signalling relationships  |
| `layout-grid` | ui-design | Define a responsive grid — columns, gutters, margins, and breakpoint behaviour. Use when establishing page structure. For the spacing scale  |
| `platform-conventions` | ui-design | Design to iOS and Android conventions — what each OS mandates, where they diverge, and when to unify. Use when shipping native apps. For bre |
| `readable-measure` | ui-design | Set line length and measure for comfortable reading across type sizes and breakpoints. Use when tuning body text. Covers measure only — for  |
| `responsive-design` | ui-design | Design layouts and interactions that adapt across screen sizes and input methods. Use when one design must serve many viewports. For the und |
| `spacing-system` | ui-design | Create a spacing scale from a base unit with rules for when each step applies. Use when standardising padding and margins. For page-level co |
| `typography-scale` | ui-design | Create a modular type scale with size, weight, and line-height relationships. Use when establishing typographic structure. For line length o |
| `visual-hierarchy` | ui-design | Establish hierarchy through size, weight, colour, spacing, and position so the eye lands in the intended order. Use when composing new work. |
| `von-restorff-effect` | ui-design | Apply the Von Restorff Effect — the element that differs from its neighbours is the one remembered. Use when a single action must dominate.  |
| `business-design` | ux-strategy | Read financials, map competitive landscapes, and argue design decisions in the language of value. Use when defending design to commercial st |
| `competitive-analysis` | ux-strategy | Compare UX patterns, features, strengths, and gaps across rival products. Use when you need to know what others actually do. For deliberatel |
| `content-strategy` | ux-strategy | Define what content a product needs, how it is structured, and who owns it. Use when content itself is the problem. For the words in the int |
| `design-brief` | ux-strategy | Write a project brief — problem space, constraints, audience, and success criteria. Use at kickoff for one specific project. For long-horizo |
| `design-principles` | ux-strategy | Define actionable principles that resolve trade-offs when the team disagrees. Use when the same decisions keep getting relitigated. For a si |
| `experience-map` | ux-strategy | Map the full ecosystem of touchpoints, channels, and relationships across a service. Use when the experience spans more than one product. Fo |
| `information-architecture` | ux-strategy | Design content structure, hierarchy, labelling, and the navigation model. Use when organising what exists. For the UI that exposes it use `n |
| `metrics-definition` | ux-strategy | Define UX metrics and KPIs that connect design decisions to measurable outcomes. Use when choosing what to measure. For presenting the resul |
| `north-star-vision` | ux-strategy | Articulate a long-horizon product vision that aligns teams and anchors strategy. Use when direction is contested or absent. For near-term pr |
| `opportunity-framework` | ux-strategy | Identify, score, and prioritise design opportunities against impact and effort. Use when there are more ideas than capacity. For framing the |
| `service-blueprint` | ux-strategy | Map service delivery across frontstage actions, backstage processes, and supporting systems. Use when staff and operations are part of the e |
| `stakeholder-alignment` | ux-strategy | Build alignment artifacts — responsibility matrices, decision rights, and communication plans. Use when unclear ownership stalls decisions.  |
| `critique-brand-consistency` | visual-critique | Critique a rendered screen against mood.md, voice.md, and tokens.md. Use when those brand files exist and you are checking compliance. For d |
| `critique-information-density` | visual-critique | Critique a rendered screen's density — cognitive load, content prioritisation, scanning patterns, and progressive disclosure. Use when a scr |
