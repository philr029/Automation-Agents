"use client";
import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import type { F } from "../record-form";
export type Row = Record<string, any>;
export const list = (path: string) => `${path}${path.includes("?") ? "&" : "?"}limit=500`;
export const named = (rows?: Row[]) => (rows ?? []).map((r) => ({ value: r.id as string, label: r.name as string }));
export const STATUSES = ["planning", "active", "reporting", "complete", "archived"];

export const engagementFields = (clients?: Row[], projects?: Row[]): F[] => [
  { name: "name", label: "Name", required: true, placeholder: "Spring infrastructure assessment" },
  { name: "client_id", label: "Client", type: "select", options: named(clients), blank: "No client", half: true },
  { name: "project_id", label: "Project", type: "select", options: named(projects), blank: "No project", half: true },
  { name: "kind", label: "Type", type: "select", options: ["assessment", "penetration_test", "configuration_review", "retest", "imported_report"], half: true },
  { name: "methodology", label: "Methodology", type: "select", options: ["ptes", "owasp_wstg", "nist_800_115", "custom"], half: true },
  { name: "starts_on", label: "Starts", type: "date", half: true }, { name: "ends_on", label: "Ends", type: "date", half: true },
];
export const clientFields: F[] = [{ name: "name", label: "Name", required: true }, { name: "contact_name", label: "Contact name", half: true }, { name: "contact_email", label: "Contact email", half: true }, { name: "notes", label: "Notes", type: "textarea" }];
export const projectFields: F[] = [{ name: "name", label: "Name", required: true }, { name: "status", label: "Status", type: "select", options: ["active", "paused", "complete", "archived"] }, { name: "description", label: "Description", type: "textarea" }];
export const assetFields: F[] = [
  { name: "name", label: "Name", required: true, half: true }, { name: "identifier", label: "Address or identifier", half: true, mono: true, help: "Hostname, address, range or URL" },
  { name: "scope", label: "Scope", type: "select", options: ["in_scope", "excluded", { value: "inventory", label: "Inventory only" }], half: true }, { name: "criticality", label: "Criticality", type: "select", options: ["critical", "high", "medium", "low", "info"], default: "medium", half: true },
  { name: "kind", label: "Type", type: "select", options: ["host", "network", "web_application", "api", "cloud", "identity", "mobile", "physical", "other"], half: true }, { name: "owner", label: "Owner", half: true }, { name: "notes", label: "Notes", type: "textarea" },
];
export { useParam as useFilter } from "@/lib/params";
