import { ClientSecretCredential } from "@azure/identity";
import { Client } from "@microsoft/microsoft-graph-client";
import { TokenCredentialAuthenticationProvider } from "@microsoft/microsoft-graph-client/authProviders/azureTokenCredentials";

function getGraphClient(): Client {
  const tenantId = process.env.MAIL_TENANT_ID!;
  const clientId = process.env.AZURE_AD_CLIENT_ID!;
  const clientSecret = process.env.AZURE_AD_CLIENT_SECRET!;

  const credential = new ClientSecretCredential(tenantId, clientId, clientSecret);
  const authProvider = new TokenCredentialAuthenticationProvider(credential, {
    scopes: ["https://graph.microsoft.com/.default"],
  });

  return Client.initWithMiddleware({ authProvider });
}

export async function sendEmail(
  to: string | string[],
  subject: string,
  html: string
): Promise<void> {
  const client = getGraphClient();
  const from = process.env.MAIL_FROM!;
  const recipients = Array.isArray(to) ? to : [to];

  await client.api(`/users/${from}/sendMail`).post({
    message: {
      subject,
      body: { contentType: "HTML", content: html },
      from: {
        emailAddress: { address: from, name: "PMS - Payment Management" },
      },
      toRecipients: recipients.map((address) => ({
        emailAddress: { address },
      })),
    },
    saveToSentItems: false,
  });
}
