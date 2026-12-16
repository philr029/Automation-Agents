import { ConfidentialClientApplication, type Configuration } from "@azure/msal-node";
import { env } from "./env";
import { ConnectorError } from "./http";

let app: ConfidentialClientApplication | undefined;

export function msalConfig(): Configuration {
  if (!env.tenantId || !env.clientId) throw new ConnectorError("config", "ENTRA_TENANT_ID and ENTRA_CLIENT_ID are not configured");
  // Certificate credentials are preferred over client secrets (Microsoft identity platform guidance).
  const auth: Configuration["auth"] = { clientId: env.clientId, authority: `https://login.microsoftonline.com/${env.tenantId}` };
  if (env.clientCertThumbprint && env.clientCertPrivateKey)
    auth.clientCertificate = { thumbprintSha256: env.clientCertThumbprint, privateKey: env.clientCertPrivateKey.replace(/\\n/g, "\n") };
  else if (env.clientSecret) auth.clientSecret = env.clientSecret;
  else throw new ConnectorError("config", "No application credential configured (certificate or ENTRA_CLIENT_SECRET)");
  return { auth };
}

export function msalApp() { return (app ??= new ConfidentialClientApplication(msalConfig())); }

/** App-only (client credentials) token for Graph or Dataverse. MSAL caches and refreshes it. */
export async function getAppToken(scope: string): Promise<string> {
  try {
    const r = await msalApp().acquireTokenByClientCredential({ scopes: [scope] });
    if (!r?.accessToken) throw new Error("no token returned");
    return r.accessToken;
  } catch (e) {
    if (e instanceof ConnectorError) throw e;
    throw new ConnectorError("auth", `Microsoft Entra ID did not issue a token for ${scope}: ${(e as Error).message.split("\n")[0]}`);
  }
}
