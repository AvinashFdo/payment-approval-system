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

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export async function sendEmail(
  to: string | string[],
  subject: string,
  html: string,
  attachments?: EmailAttachment[],
  // Optional CC recipient(s). Appended at the end as an optional param specifically so every
  // existing call site (none of which pass a 5th argument) is completely unaffected - this is
  // additive only, not a signature change for anyone who doesn't need it.
  cc?: string | string[]
): Promise<void> {
  const client = getGraphClient();
  const from = process.env.MAIL_FROM!;
  const recipients = Array.isArray(to) ? to : [to];
  const ccRecipients = cc ? (Array.isArray(cc) ? cc : [cc]) : [];

  await client.api(`/users/${from}/sendMail`).post({
    message: {
      subject,
      body: { contentType: "HTML", content: html },
      from: {
        emailAddress: { address: from, name: "Payment Approvals" },
      },
      toRecipients: recipients.map((address) => ({
        emailAddress: { address },
      })),
      ...(ccRecipients.length > 0
        ? {
            ccRecipients: ccRecipients.map((address) => ({
              emailAddress: { address },
            })),
          }
        : {}),
      ...(attachments && attachments.length > 0
        ? {
            attachments: attachments.map((att) => ({
              "@odata.type": "#microsoft.graph.fileAttachment",
              name: att.filename,
              contentType: att.contentType,
              contentBytes: att.content.toString("base64"),
            })),
          }
        : {}),
    },
    saveToSentItems: false,
  });
}
