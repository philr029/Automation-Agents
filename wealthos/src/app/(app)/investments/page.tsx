import type { Metadata } from "next";
import { PortfolioView } from "@/components/portfolio-view";
import { PageHeader } from "@/components/ui";
import { getPageData } from "@/lib/page-data";

export const metadata: Metadata = { title: "Investments" };

export default async function InvestmentsPage() {
  const { data, now } = await getPageData();
  return (
    <>
      <PageHeader
        title="Investments"
        description="ISAs, general accounts and other investments, including accounts held with InvestEngine or Plum. All figures are entered by hand or imported from a CSV file: there is no live link to any provider."
      />
      <PortfolioView data={data} classes={["investment"]} now={now} noun="investment" />
    </>
  );
}
