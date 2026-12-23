# AI agents

Eight specialist agents can be called from workflow steps: lead extraction, lead qualification,
data validation, duplicate detection, CRM administration, customer communications, workflow
monitoring and error investigation.

## What an agent may do

- **Answer in a fixed format.** Each role has an output schema. An answer that does not match is
  discarded and the role's built-in rules answer instead.
- **Use only authorised tools.** The tools available in a step are the intersection of: the tools
  the role defines, the tools an administrator ticked for the agent, and the tools the workflow
  step allows. A call to anything else is refused and recorded.
- **Read, and propose.** Read tools return data scoped to the enquiry the run is about. The two
  "propose" tools create Review Queue items. No tool writes to Dynamics, sends email to a
  customer, approves, merges, deletes or disqualifies anything.

## When a model is used

All of these must be true: the agent has a model provider from the Integration Centre; that
integration is enabled; **AI assistance is switched on in Administration**; the emergency stop is
off; and the run is not a simulation. Otherwise the built-in deterministic rules answer and no
text leaves the suite. The interface always says which engine answered.

## Protection against prompt injection

- Email bodies, form text and ticket text are passed inside a fenced block labelled as untrusted
  data, after fixed security instructions that the configurable instructions cannot replace.
- Known injection phrasing is detected and reported as a warning on the step.
- Extraction answers are **grounded**: an email address, phone number, name or company that does
  not literally appear in the source text is dropped.
- A model-supplied lead score may move the rule-based score by at most 15 points.
- Model text is stripped of markup and links before it is stored or shown.
- Credentials are sent only in HTTP headers to the provider; they are never placed in a prompt and
  never sent to the browser.

These reduce the risk; they do not make model output trustworthy. That is why every consequential
action still needs a person in the Review Queue.

## Providers

| Provider | Notes |
| --- | --- |
| Claude (Anthropic API) | Official SDK. Default model `claude-opus-5-5`, adaptive thinking, effort from the integration (default medium). **Refusal fallbacks are enabled**: if the model declines a request for policy reasons the provider may answer with another Claude model. Remove the `fallbacks` setting in `src/modules/agents/anthropic.ts` if your organisation does not want that. |
| Azure OpenAI | Your own tenant; API key or the suite's Entra identity |
| OpenAI, Gemini | API key |
| Mock model | Sandbox only; refused in production. Scripted, no data leaves the suite |

Token use is recorded per call and shown on Automation health by provider, model, agent and day.
Use only AI services your organisation has approved for customer data.
