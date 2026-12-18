import { ConfidentialClientApplication, type Configuration } from "@azure/msal-node";
import { env } from "./env";
import { ConnectorError, assertOutboundAllowed } from "./http";

let app: ConfidentialClientApplication | undefined, service: ConfidentialClientApplication | undefined;
type Cred = { clientId: string; secret?: string; thumbprint?: string; privateKey?: string; what: string };

function config(c: Cred): Configuration {
  assertOutboundAllowed(); // demo mode never builds a Microsoft identity client
  if (!env.tenantId || !c.clientId) throw new ConnectorError("config", `ENTRA_TENANT_ID and the ${c.what} client id are not configured`);
  // Certificate credentials are preferred over client secrets (Microsoft identity platform guidance).
  const auth: Configuration["auth"] = { clientId: c.clientId, authority: `https://login.microsoftonline.com/${env.tenantId}` };
  if (c.thumbprint && c.privateKey) auth.clientCertificate = { thumbprintSha256: c.thumbprint, privateKey: c.privateKey.replace(/\\n/g, "\n") };
  else if (c.secret) auth.clientSecret = c.secret;
  else throw new ConnectorError("config", `No credential configured for the ${c.what} application (certificate or client secret)`);
  return { auth };
}

/** The registration people sign in through (delegated, openid/profile/email only). */
export function msalConfig(): Configuration {
  return config({ clientId: env.clientId, secret: env.clientSecret, thumbprint: env.clientCertThumbprint, privateKey: env.clientCertPrivateKey, what: "sign-in" });
}
/**
 * The registration background processing uses (application permissions for Graph and Dataverse). Set ENTRA_SERVICE_CLIENT_ID
 * to keep it separate from sign-in, so the interactive app holds no application permissions; otherwise one registration serves both.
 */
export const separateServiceIdentity = () => !!env.serviceClientId && env.serviceClientId !== env.clientId;
export function serviceConfig(): Configuration {
  if (!separateServiceIdentity()) return msalConfig();
  return config({ clientId: env.serviceClientId, secret: env.serviceClientSecret, thumbprint: env.serviceCertThumbprint, privateKey: env.serviceCertPrivateKey, what: "service" });
}

export function msalApp() { return (app ??= new ConfidentialClientApplication(msalConfig())); }
function serviceApp() { return (service ??= new ConfidentialClientApplication(serviceConfig())); }

/** App-only (client credentials) token for Graph or Dataverse. MSAL caches and refreshes it. */
export async function getAppToken(scope: string): Promise<string> {
  try {
    const r = await serviceApp().acquireTokenByClientCredential({ scopes: [scope] });
    if (!r?.accessToken) throw new Error("no token returned");
    return r.accessToken;
  } catch (e) {
    if (e instanceof ConnectorError) throw e;
    throw new ConnectorError("auth", `Microsoft Entra ID did not issue a token for ${scope}: ${(e as Error).message.split("\n")[0]}`);
  }
}
