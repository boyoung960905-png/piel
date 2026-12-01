import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function firstNumber(html: string, patterns: RegExp[]): number | null {
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (!match?.[1]) continue;
    const value = Number(match[1].replace(/[^0-9]/g, ""));
    if (Number.isSafeInteger(value) && value > 0) return value;
  }
  return null;
}

function extractName(html: string): string | null {
  const patterns = [
    /["']dispName["']\s*:\s*["']([^"']{2,200})["']/i,
    /["']productName["']\s*:\s*["']([^"']{2,200})["']/i,
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
    /<title[^>]*>([^<]+)<\/title>/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return match[1].replace(/&amp;/g, "&").trim();
  }
  return null;
}

function extractPrice(html: string): number | null {
  // SmartStore의 화면 표시 판매가 필드를 우선 확인합니다.
  // 일반 price 필드는 배송비/옵션 등 다른 가격일 수 있어 마지막에만 사용합니다.
  return firstNumber(html, [
    /["']dispDiscountedSalePrice["']\s*:\s*["']?(\d{3,})/i,
    /["']dispSalePrice["']\s*:\s*["']?(\d{3,})/i,
    /["']discountedSalePrice["']\s*:\s*["']?(\d{3,})/i,
    /["']salePrice["']\s*:\s*["']?(\d{3,})/i,
    /["']discountedPrice["']\s*:\s*["']?(\d{3,})/i,
    /["']price["']\s*:\s*["']?(\d{3,})/i,
  ]);
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const inputUrl = String(body?.url ?? "").trim();
    const parsed = new URL(inputUrl);

    if (
      parsed.protocol !== "https:" ||
      parsed.hostname.toLowerCase() !== "smartstore.naver.com" ||
      !/^\/[a-zA-Z0-9_-]+\/products\/\d+\/?$/.test(parsed.pathname)
    ) {
      return NextResponse.json(
        { error: "네이버 스마트스토어 상품 주소 형식을 확인해 주세요." },
        { status: 400 }
      );
    }

    // URL의 #ZOOM 같은 브라우저 전용 fragment는 요청에서 제외합니다.
    parsed.hash = "";

    const response = await fetch(parsed.toString(), {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8",
        Referer: "https://smartstore.naver.com/",
      },
      redirect: "follow",
      cache: "no-store",
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `네이버 페이지 응답 오류 (${response.status})` },
        { status: 422 }
      );
    }

    const finalUrl = new URL(response.url);
    if (finalUrl.hostname.toLowerCase() !== "smartstore.naver.com") {
      return NextResponse.json(
        { error: "네이버 외부 주소로 이동해 조회를 중단했어요." },
        { status: 400 }
      );
    }

    const html = await response.text();
    const salePrice = extractPrice(html);
    const name = extractName(html);

    if (!salePrice) {
      return NextResponse.json(
        {
          error:
            "네이버가 서버 요청에 상품 가격 데이터를 전달하지 않았어요. 페이지 차단 또는 데이터 로딩 방식 때문일 수 있어요.",
          debug: {
            httpStatus: response.status,
            htmlLength: html.length,
            hasDispName: html.includes("dispName"),
            hasDispPrice: html.includes("dispDiscountedSalePrice") || html.includes("dispSalePrice"),
          },
        },
        { status: 422 }
      );
    }

    return NextResponse.json({ name, salePrice });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "상품 정보를 읽지 못했어요.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
