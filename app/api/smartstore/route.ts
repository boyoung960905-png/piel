import { NextResponse } from "next/server";

export const runtime = "nodejs";

function findProductData(value: any, found: { name?: string; price?: number }) {
  if (!value || typeof value !== "object") return;

  if (Array.isArray(value)) {
    for (const item of value) findProductData(item, found);
    return;
  }

  const type = value["@type"];
  const isProduct = type === "Product" || (Array.isArray(type) && type.includes("Product"));
  if (isProduct && typeof value.name === "string" && !found.name) {
    found.name = value.name;
  }

  const offers = value.offers;
  const offerList = Array.isArray(offers) ? offers : offers ? [offers] : [];
  for (const offer of offerList) {
    const raw = offer?.price ?? offer?.lowPrice ?? offer?.priceSpecification?.price;
    const price = Number(String(raw ?? "").replace(/[^\d.]/g, ""));
    if (Number.isFinite(price) && price > 0 && !found.price) found.price = Math.round(price);
  }

  for (const [key, child] of Object.entries(value)) {
    if (key === "offers") continue;
    findProductData(child, found);
  }
}

function extractPriceFromHtml(html: string) {
  const patterns = [
    /["']salePrice["']\s*:\s*["']?(\d{3,})/i,
    /["']discountedPrice["']\s*:\s*["']?(\d{3,})/i,
    /["']price["']\s*:\s*["']?(\d{3,})/i,
    /"price"\s*:\s*"?(\d{3,})"?/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > 0) return value;
    }
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const inputUrl = String(body?.url ?? "");
    const parsed = new URL(inputUrl);

    if (parsed.protocol !== "https:" || !/(^|\.)smartstore\.naver\.com$/i.test(parsed.hostname)) {
      return NextResponse.json({ error: "네이버 스마트스토어 상품 주소만 조회할 수 있어요." }, { status: 400 });
    }

    const response = await fetch(parsed.toString(), {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8",
      },
      redirect: "follow",
      cache: "no-store",
    });

    if (!response.ok) {
      return NextResponse.json({ error: `스마트스토어 페이지 응답 오류 (${response.status})` }, { status: 422 });
    }

    const finalUrl = new URL(response.url);
    if (!/(^|\.)smartstore\.naver\.com$/i.test(finalUrl.hostname)) {
      return NextResponse.json({ error: "허용되지 않은 주소로 이동했어요." }, { status: 400 });
    }

    const html = await response.text();
    const found: { name?: string; price?: number } = {};
    const scripts = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) ?? [];

    for (const script of scripts) {
      const jsonText = script.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
      try {
        findProductData(JSON.parse(jsonText), found);
      } catch {
        // 스마트스토어 페이지의 JSON-LD가 깨져 있어도 다음 데이터 형식을 확인합니다.
      }
    }

    if (!found.price) found.price = extractPriceFromHtml(html) ?? undefined;

    if (!found.price) {
      return NextResponse.json({ error: "페이지에서 판매가를 찾지 못했어요. 네이버가 가격 정보를 숨겼거나 페이지 형식이 달라졌을 수 있어요." }, { status: 422 });
    }

    return NextResponse.json({ name: found.name ?? null, salePrice: found.price });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "상품 정보를 읽지 못했어요." }, { status: 500 });
  }
}
