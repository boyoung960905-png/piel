
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REDIRECT_URI =
  "https://piel-hwfv4iaqy-piel2.vercel.app/api/cafe24/callback";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const savedState = request.cookies.get("cafe24_oauth_state")?.value;

  const fail = (message: string, status = 400) => {
    const response = NextResponse.json({ error: message }, { status });
    response.cookies.delete("cafe24_oauth_state");
    return response;
  };

  if (searchParams.get("error")) {
    return fail("카페24 인증이 취소되었거나 거부되었습니다.");
  }

  if (!state || !savedState || state !== savedState) {
    return fail("인증 상태가 일치하지 않습니다. 다시 연결해 주세요.");
  }

  if (!code) {
    return fail("카페24 인증 코드가 없습니다.");
  }

  const clientId = process.env.CAFE24_CLIENT_ID;
  const clientSecret = process.env.CAFE24_CLIENT_SECRET;
  const mallId = process.env.CAFE24_MALL_ID;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecret = process.env.SUPABASE_SECRET_KEY;

  if (
    !clientId ||
    !clientSecret ||
    !mallId ||
    !supabaseUrl ||
    !supabaseSecret
  ) {
    return fail("서버 환경변수 설정을 확인해 주세요.", 500);
  }

  try {
    const basicAuth = Buffer.from(
      `${clientId}:${clientSecret}`
    ).toString("base64");

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
    });

    const tokenResponse = await fetch(
      `https://${mallId}.cafe24api.com/api/v2/oauth/token`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
        cache: "no-store",
      }
    );

    if (!tokenResponse.ok) {
      return fail("카페24 토큰 발급에 실패했습니다. 인증을 다시 시도해 주세요.", 502);
    }

    const tokenData = await tokenResponse.json();

    if (!tokenData.access_token || !tokenData.refresh_token) {
      return fail("카페24 토큰 응답이 올바르지 않습니다.", 502);
    }

    const supabase = createClient(supabaseUrl, supabaseSecret, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });

    const { error: saveError } = await supabase
      .from("cafe24_tokens")
      .upsert(
        {
          id: "main",
          mall_id: mallId,
          access_token: tokenData.access_token,
          refresh_token: tokenData.refresh_token,
          expires_at: tokenData.expires_at ?? null,
          refresh_token_expires_at:
            tokenData.refresh_token_expires_at ?? null,
          scope: Array.isArray(tokenData.scopes)
            ? tokenData.scopes.join(" ")
            : null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

    if (saveError) {
      return fail("토큰 저장에 실패했습니다. 서버 설정을 확인해 주세요.", 500);
    }

    const response = NextResponse.redirect(
      new URL("/?cafe24=connected", request.url)
    );
    response.cookies.delete("cafe24_oauth_state");

    return response;
  } catch {
    return fail("인증 처리 중 오류가 발생했습니다.", 500);
  }
}
