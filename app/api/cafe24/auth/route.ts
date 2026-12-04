
import { NextResponse } from "next/server";
import { randomBytes } from "crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const clientId = process.env.CAFE24_CLIENT_ID;
  const mallId = process.env.CAFE24_MALL_ID;

  if (!clientId || !mallId) {
    return NextResponse.json(
      { error: "카페24 환경변수가 설정되지 않았습니다." },
      { status: 500 }
    );
  }

  const redirectUri =
    "https://piel-hwfv4iaqy-piel2.vercel.app/api/cafe24/callback";

  const state = randomBytes(32).toString("hex");

  const authUrl = new URL(
    `https://${mallId}.cafe24api.com/api/v2/oauth/authorize`
  );

  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set(
    "scope",
    "mall.read_product mall.write_product"
  );

  const response = NextResponse.redirect(authUrl);

  response.cookies.set("cafe24_oauth_state", state, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/api/cafe24",
    maxAge: 600,
  });

  return response;
}
