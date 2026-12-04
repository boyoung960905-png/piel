
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const API_VERSION = "2026-09-01";

export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseSecret = process.env.SUPABASE_SECRET_KEY;
  const clientId = process.env.CAFE24_CLIENT_ID;
  const clientSecret = process.env.CAFE24_CLIENT_SECRET;
  const mallId = process.env.CAFE24_MALL_ID;

  if (!supabaseUrl || !supabaseSecret || !clientId || !clientSecret || !mallId) {
    return NextResponse.json(
      { error: "서버 환경변수를 확인해 주세요." },
      { status: 500 }
    );
  }

  const supabase = createClient(supabaseUrl, supabaseSecret, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  try {
    const { data: saved, error: readError } = await supabase
      .from("cafe24_tokens")
      .select("*")
      .eq("id", "main")
      .single();

    if (readError || !saved) {
      return NextResponse.json(
        { error: "카페24 연결 정보를 찾을 수 없습니다." },
        { status: 401 }
      );
    }

    let accessToken = saved.access_token;
    let refreshToken = saved.refresh_token;

    const basicAuth = Buffer.from(
      `${clientId}:${clientSecret}`
    ).toString("base64");

    const refreshAccessToken = async () => {
      const body = new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      });

      const response = await fetch(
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

      if (!response.ok) {
        throw new Error("TOKEN_REFRESH_FAILED");
      }

      const tokens = await response.json();

      if (!tokens.access_token || !tokens.refresh_token) {
        throw new Error("INVALID_TOKEN_RESPONSE");
      }

      const { error } = await supabase
        .from("cafe24_tokens")
        .update({
          access_token: tokens.access_token,
          refresh_token: tokens.refresh_token,
          expires_at: tokens.expires_at ?? null,
          refresh_token_expires_at:
            tokens.refresh_token_expires_at ?? null,
          scope: Array.isArray(tokens.scopes)
            ? tokens.scopes.join(" ")
            : saved.scope,
          updated_at: new Date().toISOString(),
        })
        .eq("id", "main");

      if (error) {
        throw new Error("TOKEN_SAVE_FAILED");
      }

      accessToken = tokens.access_token;
      refreshToken = tokens.refresh_token;
    };

    const expiresAt = saved.expires_at
      ? new Date(saved.expires_at).getTime()
      : null;

    if (expiresAt !== null && expiresAt <= Date.now() + 5 * 60 * 1000) {
      await refreshAccessToken();
    }

    const fetchProducts = async () => {
      return fetch(
        `https://${mallId}.cafe24api.com/api/v2/admin/products?limit=100&offset=0`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
            "X-Cafe24-Api-Version": API_VERSION,
          },
          cache: "no-store",
        }
      );
    };

    let productResponse = await fetchProducts();

    if (productResponse.status === 401) {
      await refreshAccessToken();
      productResponse = await fetchProducts();
    }

    if (!productResponse.ok) {
      return NextResponse.json(
        {
          error: "카페24 상품 조회에 실패했습니다.",
          status: productResponse.status,
        },
        { status: 502 }
      );
    }

    const result = await productResponse.json();

    return NextResponse.json({
      success: true,
      mall_id: mallId,
      total: result.products?.length ?? 0,
      products: result.products ?? [],
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "UNKNOWN_ERROR";

    const status = message === "TOKEN_REFRESH_FAILED" ? 401 : 500;

    return NextResponse.json(
      { error: "카페24 상품 조회 처리 중 오류가 발생했습니다.", reason: message },
      { status }
    );
  }
}
