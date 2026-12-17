import { getServerSession, type NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";
import AzureADProvider from "next-auth/providers/azure-ad";
import type { Adapter, AdapterAccount } from "next-auth/adapters";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { compare } from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspace } from "@/lib/workspace";
import { BASE_GOOGLE_SCOPES, shouldReplaceGrant } from "@/lib/google-scopes";
import { OUTLOOK_PROVIDER, OUTLOOK_SCOPES, isOutlookConfigured, outlookTenant } from "@/lib/microsoft";
import { clientIp, consume, resetLimit, MINUTE } from "@/lib/rate-limit";
import { billingEnabled, inboxLimitReached } from "@/lib/billing";

const LOGIN_FAILURES_ALLOWED = 10;
const LOGIN_FAILURES_PER_EMAIL = 50;
const LOGIN_WINDOW_MS = 15 * MINUTE;
const DUMMY_HASH = "$2b$10$Z9XIXdCTxQgJm4FDEm7RKe.1.m.3IcpG10nJFE5kp787u8XrxIOGC";

const ACCOUNT_FIELDS = [
  "userId", "type", "provider", "providerAccountId", "refresh_token", "access_token", "expires_at",
  "refresh_token_expires_in", "token_type", "scope", "id_token", "session_state",
] as const;

function prismaAdapter(): Adapter {
  const base = PrismaAdapter(prisma) as Adapter;
  return {
    ...base,
    linkAccount: (account: AdapterAccount) => {
      const clean = Object.fromEntries(
        ACCOUNT_FIELDS.filter((k) => account[k] !== undefined).map((k) => [k, account[k]])
      ) as AdapterAccount;
      return base.linkAccount!(clean);
    },
  };
}

const outlookProviders = isOutlookConfigured()
  ? [
      AzureADProvider({
        clientId: process.env.AZURE_AD_CLIENT_ID as string,
        clientSecret: process.env.AZURE_AD_CLIENT_SECRET as string,
        tenantId: outlookTenant(),
        allowDangerousEmailAccountLinking: false,
        authorization: { params: { scope: OUTLOOK_SCOPES.join(" ") } },
      }),
    ]
  : [];

export const authOptions: NextAuthOptions = {
  adapter: prismaAdapter(),

  events: {
    async createUser({ user }) {
      await prisma.user.update({
        where: { id: user.id },
        data: { role: "CEO", accessLevel: "ADMIN" },
      });
      await getActiveWorkspace(user.id).catch((err) => console.error("[workspace] create on sign-up failed:", err));
    },
  },

  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
      allowDangerousEmailAccountLinking: false,
      authorization: {
        params: {
          scope: BASE_GOOGLE_SCOPES.join(" "),
          include_granted_scopes: "true",
        },
      },
    }),

    ...outlookProviders,

    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }

        try {
          const email = credentials.email.toLowerCase().trim();
          const raw = (req?.headers ?? {}) as Record<string, unknown>;
          const ip = clientIp(
            new Headers(
              Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === "string")
            )
          );
          const keys = [
            { key: `login:${email}:${ip}`, limit: LOGIN_FAILURES_ALLOWED },
            { key: `login:${email}`, limit: LOGIN_FAILURES_PER_EMAIL },
          ];
          for (const k of keys) {
            if (!(await consume(k.key, k.limit, LOGIN_WINDOW_MS))) return null;
          }
          const user = await prisma.user.findUnique({ where: { email } });

          const valid = await compare(credentials.password, user?.password ?? DUMMY_HASH);
          if (!user?.password || !valid) {
            return null;
          }
          await Promise.all(keys.map((k) => resetLimit(k.key)));

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            image: user.image,
            role: user.role,
            workspaceType: user.workspaceType,
            onboarded: user.onboarded,
          };
        } catch (e) {
          console.error("[auth] authorize threw:", e);
          return null;
        }
      },
    }),
  ],

  session: {
    strategy: "jwt",
  },

  callbacks: {
    async signIn({ account }) {
      if (account && (account.provider === "google" || account.provider === OUTLOOK_PROVIDER) && billingEnabled()) {
        const known = await prisma.account.findUnique({
          where: { provider_providerAccountId: { provider: account.provider, providerAccountId: account.providerAccountId } },
          select: { userId: true },
        });
        const current = known ? null : await getServerSession(authOptions).catch(() => null);
        const currentId = current?.user?.id;
        if (currentId) {
          const ws = await getActiveWorkspace(currentId);
          if (await inboxLimitReached(currentId, ws.workspaceId, OUTLOOK_PROVIDER)) return "/settings/billing?limit=inbox";
        }
      }

      if (account?.provider === "google" && account.access_token) {
        const existing = await prisma.account.findFirst({
          where: { provider: "google", providerAccountId: account.providerAccountId },
          select: { scope: true },
        });
        if (existing && shouldReplaceGrant(existing.scope, account.scope)) {
          await prisma.account.updateMany({
            where: {
              provider: "google",
              providerAccountId: account.providerAccountId,
            },
            data: {
              access_token: account.access_token,
              refresh_token: account.refresh_token ?? undefined,
              expires_at: account.expires_at,
              token_type: account.token_type,
              scope: account.scope,
              id_token: account.id_token,
            },
          });
        }
      }

      if (account?.provider === OUTLOOK_PROVIDER) {
        const current = await getServerSession(authOptions).catch(() => null);
        const currentId = current?.user?.id ?? null;
        if (!currentId) return "/login?error=OutlookConnectOnly";
        const linked = await prisma.account.findUnique({
          where: { provider_providerAccountId: { provider: OUTLOOK_PROVIDER, providerAccountId: account.providerAccountId } },
          select: { userId: true },
        });
        if (linked && linked.userId !== currentId) return "/inbox?error=OutlookInUse";
      }

      if (account?.provider === OUTLOOK_PROVIDER && account.access_token) {
        const current = await getServerSession(authOptions).catch(() => null);
        await prisma.account.updateMany({
          where: {
            provider: OUTLOOK_PROVIDER,
            providerAccountId: account.providerAccountId,
            userId: current?.user?.id ?? "__none__",
          },
          data: {
            access_token: account.access_token,
            refresh_token: account.refresh_token ?? undefined,
            expires_at: account.expires_at,
            token_type: account.token_type,
            scope: account.scope,
            id_token: account.id_token,
          },
        });
      }

      return true;
    },

    async jwt({ token, user, trigger, session }) {
      if (user) {
        const u = user as typeof user & {
          role: import("@prisma/client").Role | null;
          workspaceType: import("@prisma/client").WorkspaceType | null;
          onboarded: boolean;
        };

        token.id = u.id;
        token.role = u.role;
        token.workspaceType = u.workspaceType;
        token.onboarded = u.onboarded;
      }

      if (trigger === "update" && session) {
        if (session.onboarded !== undefined) {
          token.onboarded = session.onboarded;
        }
        if (session.role !== undefined) {
          token.role = session.role;
        }
        if (session.workspaceType !== undefined) {
          token.workspaceType = session.workspaceType;
        }
      }

      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role =
          token.role as import("@prisma/client").Role | null;
        session.user.workspaceType =
          token.workspaceType as import("@prisma/client").WorkspaceType | null;
        session.user.onboarded = token.onboarded as boolean;
      }

      return session;
    },
  },

  pages: {
    signIn: "/login",
    error: "/login",
  },
};