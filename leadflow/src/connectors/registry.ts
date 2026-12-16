import type { SourceKind } from "@/domain/types";
import { mockConnectors, mockCrmProvider } from "@/mock/connectors";
import { dataverseProvider } from "./dataverse";
import { freshdeskConnector } from "./freshdesk";
import { graphMailConnector } from "./graphMail";
import { restApiConnector } from "./restApi";
import { csvConnector, leadpagesConnector, webhookConnector } from "./simple";
import type { Connector, CrmProvider, SourceRow } from "./types";
import { wordpressConnector } from "./wordpress";

/** Adding a lead source = one Connector implementation + one line here. Nothing else changes. */
const live: Partial<Record<SourceKind, Connector>> = {
  graph_mail: graphMailConnector, freshdesk: freshdeskConnector, wordpress: wordpressConnector,
  leadpages: leadpagesConnector, webhook: webhookConnector, csv: csvConnector, rest_api: restApiConnector,
};

export function connectorFor(source: Pick<SourceRow, "kind" | "mode">): Connector | undefined {
  const kind = source.kind as SourceKind;
  // Inbound webhooks and CSV uploads always go through the real, verifying implementation.
  return source.mode === "mock" ? { ...live[kind], ...mockConnectors[kind] } as Connector : live[kind];
}
export const liveConnector = (kind: string) => live[kind as SourceKind];
export const crmProviderFor = (source: Pick<SourceRow, "mode">): CrmProvider => (source.mode === "mock" ? mockCrmProvider : dataverseProvider);
