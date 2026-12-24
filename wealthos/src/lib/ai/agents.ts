import type { AiScope } from "../data/schema";

export type AgentKey =
  | "portfolio_analyst"
  | "budget_analyst"
  | "wealth_strategist"
  | "subscription_analyst"
  | "risk_analyst"
  | "research_agent"
  | "monthly_review";

export interface AgentDef {
  key: AgentKey;
  name: string;
  summary: string;
  /** Data areas this agent reads. It never sees anything outside these, and only those the user has allowed. */
  scopes: AiScope[];
  /** Role-specific instruction appended to the shared rules. */
  brief: string;
  starter: string;
}

export const AGENTS: AgentDef[] = [
  {
    key: "portfolio_analyst",
    name: "Portfolio Analyst",
    summary: "Allocation, concentration, fees and returns across your investments and pensions.",
    scopes: ["investments"],
    brief: "Explain the portfolio's allocation, diversification, concentration, costs and measured returns. Do not recommend buying or selling any named product.",
    starter: "How diversified is my portfolio, and what am I paying in fees?",
  },
  {
    key: "budget_analyst",
    name: "Budget Analyst",
    summary: "Income, spending by category, budgets and savings rate.",
    scopes: ["budget"],
    brief: "Explain income, spending patterns, budget overruns and the savings rate. Point out the largest movable items without judging lifestyle choices.",
    starter: "Where is my money going this month?",
  },
  {
    key: "wealth_strategist",
    name: "Wealth Strategist",
    summary: "The whole picture: net worth, goals, contributions and long-term projection.",
    scopes: ["accounts", "investments", "budget", "goals"],
    brief: "Connect net worth, goals, contributions and the long-term projection into a coherent picture. Present options and trade-offs, not instructions.",
    starter: "Am I on track for my goals, and what are my options?",
  },
  {
    key: "subscription_analyst",
    name: "Subscription Analyst",
    summary: "Recurring services: total cost, overlaps, price rises and low-value items.",
    scopes: ["subscriptions"],
    brief: "Summarise subscription costs and the review findings. Suggest what to review; never state that something should be cancelled.",
    starter: "Which subscriptions should I review first?",
  },
  {
    key: "risk_analyst",
    name: "Financial Risk Analyst",
    summary: "Emergency cover, debt, concentration and cash flow resilience.",
    scopes: ["accounts", "investments", "budget"],
    brief: "Assess resilience: emergency fund cover, liabilities, concentration and dependence on a single income. Rank the risks by how exposed the figures show the user to be.",
    starter: "What are the biggest financial risks in my current position?",
  },
  {
    key: "research_agent",
    name: "Financial Research Agent",
    summary: "General explanations of UK personal finance concepts. Uses none of your data.",
    scopes: [],
    brief: "Answer general UK personal finance questions in an educational way, using the reference figures supplied. Say plainly when a rule may have changed and point to GOV.UK. You have no access to the user's finances.",
    starter: "How does a Lifetime ISA differ from a Stocks and Shares ISA?",
  },
  {
    key: "monthly_review",
    name: "Monthly Review Agent",
    summary: "A written review of the month across every area you have allowed.",
    scopes: ["accounts", "investments", "budget", "subscriptions", "goals"],
    brief: "Write a concise monthly review: what changed, what went well, what needs attention next month.",
    starter: "Write my review for this month.",
  },
];

export const getAgent = (key: string): AgentDef | undefined => AGENTS.find((a) => a.key === key);

export const SCOPE_LABELS: Record<AiScope, string> = {
  accounts: "Account totals and net worth",
  investments: "Investments and pensions",
  budget: "Income, spending and budgets",
  subscriptions: "Subscriptions",
  goals: "Goals",
};
