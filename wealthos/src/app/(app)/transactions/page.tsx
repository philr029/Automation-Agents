import type { Metadata } from "next";
import Link from "next/link";
import { ListOrdered } from "lucide-react";
import { CsvImport } from "@/components/csv-import";
import { EntityDialog } from "@/components/entity-form";
import { Badge, buttonVariants, Card, EmptyState, fieldClass, PageHeader, TableWrap, Td, Th } from "@/components/ui";
import { cn } from "@/lib/cn";
import { formatDate, formatMonthLong, lastMonthKeys, monthKey, todayISO } from "@/lib/dates";
import { transactionFields } from "@/lib/fields";
import { accountClass } from "@/lib/insights";
import { formatGBP2, sum } from "@/lib/money";
import { getPageData } from "@/lib/page-data";

export const metadata: Metadata = { title: "Transactions" };

const PAGE = 50;

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ month?: string; category?: string; q?: string; page?: string }> }) {
  const { data, now } = await getPageData();
  const sp = await searchParams;
  const today = todayISO(now);
  const months = lastMonthKeys(today, 12).reverse();
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : "";
  const category = sp.category ?? "";
  const q = (sp.q ?? "").trim().toLowerCase().slice(0, 80);
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);

  const accountOpts = data.accounts.filter((a) => ["cash", "liability"].includes(accountClass(a))).map((a) => ({ value: a.id, label: a.name }));
  const catOpts = data.categories.map((c) => ({ value: c.id, label: c.name }));
  const fields = transactionFields(accountOpts, catOpts, today);
  const catName = new Map(data.categories.map((c) => [c.id, c.name]));

  const rows = data.transactions.filter(
    (t) => (!month || monthKey(t.date) === month) && (!category || (category === "none" ? !t.category_id : t.category_id === category)) && (!q || t.description.toLowerCase().includes(q)),
  );
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice((Math.min(page, pages) - 1) * PAGE, Math.min(page, pages) * PAGE);
  const income = sum(rows.filter((t) => t.type === "income").map((t) => t.amount));
  const spending = sum(rows.filter((t) => t.type === "expense").map((t) => Math.abs(t.amount)));
  const link = (p: number) => `/transactions?${new URLSearchParams({ ...(month && { month }), ...(category && { category }), ...(q && { q }), page: String(p) })}`;

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Income and spending, entered by hand or imported from a CSV file exported from your bank."
        actions={
          <>
            <CsvImport kind="transactions" accounts={accountOpts} />
            <EntityDialog table="transactions" fields={fields} title="Add transaction" transform="signedByType" />
          </>
        }
      />
      <form method="get" className="no-print mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        <div className="col-span-2 sm:w-56">
          <label htmlFor="q" className="mb-1.5 block text-[13px] font-medium text-ink-2">Search</label>
          <input id="q" name="q" defaultValue={sp.q ?? ""} placeholder="Description" className={fieldClass} maxLength={80} />
        </div>
        <div>
          <label htmlFor="month" className="mb-1.5 block text-[13px] font-medium text-ink-2">Month</label>
          <select id="month" name="month" defaultValue={month} className={cn(fieldClass, "sm:w-44")}>
            <option value="">All months</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {formatMonthLong(m)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="category" className="mb-1.5 block text-[13px] font-medium text-ink-2">Category</label>
          <select id="category" name="category" defaultValue={category} className={cn(fieldClass, "sm:w-44")}>
            <option value="">All categories</option>
            <option value="none">Uncategorised</option>
            {catOpts.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={cn(buttonVariants({ variant: "secondary" }), "col-span-2 sm:col-span-1")}>
          Apply filters
        </button>
      </form>

      <Card>
        {data.transactions.length === 0 ? (
          <EmptyState icon={<ListOrdered />} title="No transactions yet" body="Add transactions one at a time, or import a CSV file from your bank. Bank logins are never requested or stored." />
        ) : rows.length === 0 ? (
          <EmptyState icon={<ListOrdered />} title="Nothing matches" body="No transactions match these filters." action={<Link href="/transactions" className={buttonVariants({ variant: "secondary" })}>Clear filters</Link>} />
        ) : (
          <>
            <div className="tabular flex flex-wrap items-center justify-between gap-2 px-5 pt-4 text-[13px] text-ink-3">
              <span>
                {rows.length.toLocaleString("en-GB")} transaction{rows.length === 1 ? "" : "s"}
              </span>
              <span>
                In {formatGBP2(income)} · Out {formatGBP2(spending)}
              </span>
            </div>
            <TableWrap label="Transactions" className="mt-2">
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Description</Th>
                  <Th>Category</Th>
                  <Th numeric>Amount</Th>
                  <Th className="w-12">
                    <span className="sr-only">Edit</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id}>
                    <Td className="whitespace-nowrap">{formatDate(t.date)}</Td>
                    <Td>
                      {t.description}
                      {t.type === "transfer" ? <Badge className="ml-2">Transfer</Badge> : null}
                    </Td>
                    <Td className="text-ink-2">{t.category_id ? (catName.get(t.category_id) ?? "—") : "—"}</Td>
                    <Td numeric className={t.amount > 0 ? "text-positive" : undefined}>
                      {t.amount > 0 ? "+" : t.amount < 0 ? "−" : ""}
                      {formatGBP2(Math.abs(t.amount))}
                    </Td>
                    <Td>
                      <EntityDialog table="transactions" fields={fields} record={{ ...t, amount: Math.abs(t.amount) }} title="Edit transaction" transform="signedByType" />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            {pages > 1 ? (
              <nav aria-label="Pages" className="flex items-center justify-between px-5 py-3 text-sm">
                {page > 1 ? <Link href={link(page - 1)} className="text-accent">Newer</Link> : <span />}
                <span className="text-ink-3">
                  Page {Math.min(page, pages)} of {pages}
                </span>
                {page < pages ? <Link href={link(page + 1)} className="text-accent">Older</Link> : <span />}
              </nav>
            ) : null}
          </>
        )}
      </Card>
    </>
  );
}
