
"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";

type Product = {
  id: string;
  code: string;
  url: string;
  name: string;
  category: string;
  salePrice: string;
  consumerPrice: string;
  mainImage: string;
  productImages: string[];
  detailImages: string[];
  status: string;
};

type DbProduct = {
  id: string;
  user_id: string;
  product_code: string | null;
  source_url: string;
  product_name: string | null;
  category: string | null;
  sale_price: number | null;
  consumer_price: number | null;
  main_image_url: string | null;
  product_image_urls: string[] | null;
  detail_image_urls: string[] | null;
  status: string;
};

type Cafe24Product = {
  product_no: number;
  product_name: string;
  price: string;
  retail_price: string;
  list_image: string;
  detail_image: string;
  display: string;
  selling: string;
};

type Cafe24ProductLink = {
  product_no: number;
  product_code: string;
  product_name: string | null;
  product_url: string | null;
};

const money = (value: string | number) =>
  Number(String(value).replace(/,/g, "")) || 0;

const formatMoney = (value: string | number) =>
  money(value).toLocaleString("ko-KR");

function makeCode() {
  return `PIEL-${Date.now().toString().slice(-8)}-${Math.random()
    .toString(36)
    .slice(2, 5)
    .toUpperCase()}`;
}

function suggestedConsumerPrice(sale: number) {
  if (!sale || sale < 0) return 0;
  return (Math.floor(sale / 100000) + 1) * 100000 + 99000;
}

function convertProduct(p: DbProduct): Product {
  return {
    id: p.id,
    code: p.product_code || "",
    url: p.source_url,
    name: p.product_name || "상품명 확인 필요",
    category: p.category || "가방/키링",
    salePrice: p.sale_price?.toString() || "",
    consumerPrice: p.consumer_price?.toString() || "",
    mainImage: p.main_image_url || "",
    productImages: p.product_image_urls || [],
    detailImages: p.detail_image_urls || [],
    status: p.status || "collected",
  };
}

function storagePathFromPublicUrl(publicUrl: string) {
  try {
    const url = new URL(publicUrl);
    const marker = "/storage/v1/object/public/piel-products/";
    const index = url.pathname.indexOf(marker);
    if (index < 0) return null;
    return decodeURIComponent(
      url.pathname.slice(index + marker.length)
    );
  } catch {
    return null;
  }
}

export default function Home() {
  const [user, setUser] = useState<any>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [urls, setUrls] = useState("");
  const [products, setProducts] = useState<Product[]>([]);

  const [cafe24Products, setCafe24Products] = useState<Cafe24Product[]>([]);
  const [cafe24Loading, setCafe24Loading] = useState(false);
  const [cafe24Links, setCafe24Links] = useState<Cafe24ProductLink[]>([]);
  const [cafe24Syncing, setCafe24Syncing] = useState(false);

  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [collectingImages, setCollectingImages] = useState<string | null>(null);

  const urlList = useMemo(
    () =>
      urls
        .split(/\r?\n/)
        .map((v) => v.trim())
        .filter(Boolean),
    [urls]
  );

  // 로그인 상태 확인
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      setCheckingAuth(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  // 로그인 후 상품 목록 불러오기
  useEffect(() => {
    if (user) {
      loadProducts();
      loadCafe24Products();
      loadCafe24Links();
    } else {
      setProducts([]);
      setCafe24Products([]);
      setCafe24Links([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // 카페24 상품 불러오기
  async function loadCafe24Products() {
    setCafe24Loading(true);

    try {
      const response = await fetch("/api/cafe24/products", {
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        setNotice("카페24 상품을 불러오지 못했어요.");
        return;
      }

      setCafe24Products(result.products || []);
    } catch {
      setNotice("카페24 상품 연결에 실패했어요.");
    } finally {
      setCafe24Loading(false);
    }
  }

  // 카페24에 연결된 PIEL 관리코드 불러오기
  async function loadCafe24Links() {
    const { data, error } = await supabase
      .from("cafe24_product_links")
      .select("*")
      .order("product_no", { ascending: false });

    if (error) {
      setNotice(
        "PIEL 관리코드 목록을 불러오지 못했어요: " + error.message
      );
      return;
    }

    setCafe24Links(data || []);
  }

  // 카페24 상품에 PIEL 관리코드 연결 및 상품 마스터 등록
async function syncCafe24Links() {
  if (cafe24Products.length === 0) {
    setNotice("연결할 카페24 상품이 없어요.");
    return;
  }

  setCafe24Syncing(true);

  try {
    // 1. 기존 카페24 연결 정보 확인
    const { data: existing, error: readError } = await supabase
      .from("cafe24_product_links")
      .select("product_no");

    if (readError) throw readError;

    const existingNumbers = new Set(
      (existing || []).map((item) => Number(item.product_no))
    );

    // 2. 아직 코드가 없는 카페24 상품에만 새 코드 발급
    const newLinks = cafe24Products
      .filter(
        (product) => !existingNumbers.has(Number(product.product_no))
      )
      .map((product) => ({
        product_no: product.product_no,
        product_code: makeCode(),
        product_name: product.product_name,
        product_url: `https://piel001.cafe24.com/product/detail.html?product_no=${product.product_no}`,
      }));

    if (newLinks.length > 0) {
      const { error: insertError } = await supabase
        .from("cafe24_product_links")
        .insert(newLinks);

      if (insertError) throw insertError;
    }

    // 3. 카페24에 연결된 전체 관리코드 다시 조회
    const { data: allLinks, error: linksError } = await supabase
      .from("cafe24_product_links")
      .select("product_no, product_code");

    if (linksError) throw linksError;

    const codeByProductNo = new Map(
      (allLinks || []).map((item) => [
        Number(item.product_no),
        item.product_code,
      ])
    );

    // 4. 상품 마스터에 이미 등록된 관리코드 확인
    const codes = (allLinks || [])
      .map((item) => item.product_code)
      .filter(Boolean);

    const { data: masterProducts, error: masterReadError } =
      await supabase
        .from("products")
        .select("product_code")
        .in("product_code", codes);

    if (masterReadError) throw masterReadError;

    const existingCodes = new Set(
      (masterProducts || []).map((item) => item.product_code)
    );

    // 5. 상품 마스터에 없는 카페24 상품만 등록
    const productsToInsert = cafe24Products
      .filter((product) => {
        const code = codeByProductNo.get(Number(product.product_no));
        return code && !existingCodes.has(code);
      })
      .map((product) => {
        const code = codeByProductNo.get(Number(product.product_no));

        const salePrice = Number(product.price);
        const consumerPrice = Number(product.retail_price);
        const currentUser = user;
        if (!currentUser) throw new Error("로그인 정보가 없어요.");
        
        return {
          user_id: currentUser.id,
          product_code: code,
          product_name: product.product_name,
          source_url: `https://piel001.cafe24.com/product/detail.html?product_no=${product.product_no}`,
          sale_price:
            Number.isFinite(salePrice) && salePrice > 0
              ? salePrice
              : null,
          consumer_price:
            Number.isFinite(consumerPrice) && consumerPrice > 0
              ? consumerPrice
              : null,
          main_image_url: product.list_image || null,
          category: "가방/키링",
          status: "collected",
        };
      });

    if (productsToInsert.length > 0) {
      const { error: productsInsertError } = await supabase
        .from("products")
        .insert(productsToInsert);

      if (productsInsertError) throw productsInsertError;
    }

    // 6. 화면 갱신
    await loadCafe24Links();
    await loadProducts();

    setNotice(
      `${newLinks.length}개 신규 코드 연결, ${productsToInsert.length}개 상품 마스터 등록 완료`
    );
    } catch (error) {
    console.error("카페24 관리코드 연결 오류:", error);

    const message =
      error instanceof Error
        ? error.message
        : typeof error === "object" && error !== null && "message" in error
          ? String(error.message)
          : JSON.stringify(error);

    setNotice(`관리코드 연결 실패: ${message}`);
  } finally {
    setCafe24Syncing(false);
  }
}

  // 기존 PIEL 상품 목록 불러오기
  async function loadProducts() {
    setLoading(true);

    const { data, error } = await supabase
      .from("products")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      setNotice("상품 목록 오류: " + error.message);
    } else {
      setProducts(
        (data || []).map((p: DbProduct) => convertProduct(p))
      );
    }

    setLoading(false);
  }

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setNotice("");

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setNotice("로그인 실패: 이메일과 비밀번호를 확인해 주세요.");
    } else {
      setNotice("로그인 성공!");
      setPassword("");
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    setNotice("로그아웃했어요.");
  }

  // 스마트스토어 상품 URL 등록 및 가격 조회
  async function addProducts() {
    if (!user) return;

    const valid = urlList.filter((url) => /^https?:\/\//i.test(url));

    if (!valid.length) {
      setNotice("올바른 상품 URL을 입력해 주세요.");
      return;
    }

    const rows = valid.map((url) => ({
      user_id: user.id,
      product_code: makeCode(),
      source_url: url,
      product_name: "상품명 확인 필요",
      category: "가방/키링",
      status: "collected",
    }));

    setLoading(true);
    setNotice("상품 등록 및 스마트스토어 가격 조회 중...");

    const { data, error } = await supabase
      .from("products")
      .insert(rows)
      .select("*");

    if (error) {
      setNotice("상품 저장 실패: " + error.message);
      setLoading(false);
      return;
    }

    const added = (data || []).map((p: DbProduct) =>
      convertProduct(p)
    );

    setProducts((current) => [...added, ...current]);
    setUrls("");

    let successCount = 0;

    const results = await Promise.all(
      added.map(async (product) => {
        try {
          const response = await fetch("/api/smartstore", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: product.url }),
          });

          const result = await response.json();

          if (!response.ok || !result.salePrice) {
            return {
              id: product.id,
              error: result.error || "가격을 찾지 못했어요.",
            };
          }

          const salePrice = Number(result.salePrice);
          const consumerPrice = suggestedConsumerPrice(salePrice);

          const update: Record<string, any> = {
            sale_price: salePrice,
            consumer_price: consumerPrice,
            status: "price_checked",
          };

          if (result.name) {
            update.product_name = result.name;
          }

          const { error: updateError } = await supabase
            .from("products")
            .update(update)
            .eq("id", product.id);

          if (updateError) {
            return { id: product.id, error: updateError.message };
          }

          successCount += 1;

          return {
            id: product.id,
            salePrice: String(salePrice),
            consumerPrice: String(consumerPrice),
            name: result.name || product.name,
          };
        } catch (err: any) {
          return {
            id: product.id,
            error: err?.message || "조회 실패",
          };
        }
      })
    );

    setProducts((current) =>
      current.map((p) => {
        const result: any = results.find(
          (r: any) => r.id === p.id
        );

        if (!result || result.error) return p;

        return {
          ...p,
          salePrice: result.salePrice,
          consumerPrice: result.consumerPrice,
          name: result.name,
          status: "price_checked",
        };
      })
    );

    const failed = results.filter((r: any) => r.error).length;

    setNotice(
      `${added.length}개 상품 등록 완료 · 가격 자동 조회 ${successCount}개 성공${
        failed
          ? ` · ${failed}개는 가격을 찾지 못했어요. 직접 입력해 주세요.`
          : ""
      }`
    );

    setLoading(false);
  }

  function updateLocal(
    id: string,
    field: keyof Product,
    value: string
  ) {
    setProducts((current) =>
      current.map((p) =>
        p.id === id ? { ...p, [field]: value } : p
      )
    );
  }

  async function saveProduct(id: string) {
    const p = products.find((item) => item.id === id);
    if (!p) return;

    const sale =
      p.salePrice.trim() === "" ? null : money(p.salePrice);

    const consumer =
      p.consumerPrice.trim() === ""
        ? null
        : money(p.consumerPrice);

    if (
      (sale !== null &&
        (!Number.isInteger(sale) || sale < 0)) ||
      (consumer !== null &&
        (!Number.isInteger(consumer) || consumer < 0))
    ) {
      setNotice("가격은 0 이상의 숫자로 입력해 주세요.");
      return;
    }

    const { error } = await supabase
      .from("products")
      .update({
        product_code: p.code,
        product_name: p.name,
        category: p.category,
        sale_price: sale,
        consumer_price: consumer,
        main_image_url: p.mainImage || null,
        product_image_urls: p.productImages,
        detail_image_urls: p.detailImages,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    setNotice(
      error
        ? "저장 실패: " + error.message
        : "상품 정보를 저장했어요."
    );
  }


  // 카페24 이미지 자동 수집 및 Supabase 저장
  async function collectCafe24Images(productId: string) {
    const product = products.find((p) => p.id === productId);
    if (!product) return;

    const match = product.url.match(/[?&]product_no=(\d+)/);

    if (!match) {
      setNotice("이 상품은 카페24 상품번호를 찾을 수 없어요.");
      return;
    }

    const productNo = match[1];

    setCollectingImages(productId);
    setNotice("카페24 상품 이미지를 수집하고 있어요...");

    try {
      const response = await fetch(
        `/api/cafe24/product-images?product_no=${productNo}`,
        { cache: "no-store" }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "카페24 이미지 조회에 실패했어요."
        );
      }

      // 기존 이미지 유지 + 새 이미지 추가 + 중복 제거
      const nextProducts = Array.from(
        new Set([
          ...product.productImages,
          ...(result.product_image_urls || []),
        ])
      );

      const nextDetails = Array.from(
        new Set([
          ...product.detailImages,
          ...(result.detail_image_urls || []),
        ])
      );

      // Supabase에 이미지 주소 저장
      const { error } = await supabase
        .from("products")
        .update({
          product_image_urls: nextProducts,
          detail_image_urls: nextDetails,
          updated_at: new Date().toISOString(),
        })
        .eq("id", productId);

      if (error) throw error;

      // 화면 갱신
      setProducts((current) =>
        current.map((p) =>
          p.id === productId
            ? {
                ...p,
                productImages: nextProducts,
                detailImages: nextDetails,
              }
            : p
        )
      );

      setNotice(
        `${product.name} 이미지 수집 완료! · 상품 이미지 ${
          result.product_image_count
        }장 · 상세 이미지 ${
          result.detail_image_count
        }장 발견`
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "이미지 수집에 실패했어요.";

      setNotice(`이미지 자동 수집 실패: ${message}`);
    } finally {
      setCollectingImages(null);
    }
  }

  
  // 이미지 업로드
  async function uploadImages(
    productId: string,
    kind: "main" | "product" | "detail",
    files: FileList | null
  ) {
    if (!user || !files?.length) return;

    const product = products.find((p) => p.id === productId);
    if (!product) return;

    setUploading(`${productId}-${kind}`);

    try {
      const uploaded: string[] = [];

      for (const file of Array.from(files)) {
        if (!file.type.startsWith("image/")) continue;

        const safeName = file.name.replace(
          /[^a-zA-Z0-9._-]/g,
          "_"
        );

        const path = `${user.id}/${
          product.code || product.id
        }/${kind}/${Date.now()}-${safeName}`;

        const { error } = await supabase.storage
          .from("piel-products")
          .upload(path, file, {
            contentType: file.type,
            upsert: false,
          });

        if (error) throw error;

        const { data } = supabase.storage
          .from("piel-products")
          .getPublicUrl(path);

        uploaded.push(data.publicUrl);
      }

      const nextMain =
        kind === "main"
          ? uploaded[0] || product.mainImage
          : product.mainImage;

      const nextProducts =
        kind === "product"
          ? [...product.productImages, ...uploaded]
          : product.productImages;

      const nextDetails =
        kind === "detail"
          ? [...product.detailImages, ...uploaded]
          : product.detailImages;

      const update =
        kind === "main"
          ? { main_image_url: nextMain || null }
          : kind === "product"
            ? { product_image_urls: nextProducts }
            : { detail_image_urls: nextDetails };

      const { error: saveError } = await supabase
        .from("products")
        .update(update)
        .eq("id", productId);

      if (saveError) throw saveError;

      setProducts((current) =>
        current.map((p) =>
          p.id !== productId
            ? p
            : {
                ...p,
                mainImage: nextMain,
                productImages: nextProducts,
                detailImages: nextDetails,
              }
        )
      );

      setNotice(`${uploaded.length}개 이미지 업로드 완료!`);
    } catch (error: any) {
      setNotice("이미지 업로드 실패: " + error.message);
    } finally {
      setUploading(null);
    }
  }

  // 이미지 한 장 삭제
  async function removeImage(
    productId: string,
    kind: "main" | "product" | "detail",
    imageUrl: string
  ) {
    const product = products.find((p) => p.id === productId);
    if (!product) return;

    if (
      !window.confirm(
        "이 이미지를 삭제할까요? 저장소에서도 실제 삭제됩니다."
      )
    ) {
      return;
    }

    setDeleting(`${productId}-${kind}`);

    try {
      const path = storagePathFromPublicUrl(imageUrl);

      if (path) {
        const { error: storageError } = await supabase.storage
          .from("piel-products")
          .remove([path]);

        if (storageError) throw storageError;
      }

      const nextMain =
        kind === "main" ? "" : product.mainImage;

      const nextProducts =
        kind === "product"
          ? product.productImages.filter(
              (src) => src !== imageUrl
            )
          : product.productImages;

      const nextDetails =
        kind === "detail"
          ? product.detailImages.filter(
              (src) => src !== imageUrl
            )
          : product.detailImages;

      const update =
        kind === "main"
          ? { main_image_url: null }
          : kind === "product"
            ? { product_image_urls: nextProducts }
            : { detail_image_urls: nextDetails };

      const { error } = await supabase
        .from("products")
        .update(update)
        .eq("id", productId);

      if (error) throw error;

      setProducts((current) =>
        current.map((p) =>
          p.id !== productId
            ? p
            : {
                ...p,
                mainImage: nextMain,
                productImages: nextProducts,
                detailImages: nextDetails,
              }
        )
      );

      setNotice("이미지를 삭제했어요.");
    } catch (error: any) {
      setNotice("이미지 삭제 실패: " + error.message);
    } finally {
      setDeleting(null);
    }
  }

  // 상품 이미지 전체 삭제
  async function deleteAllImages(productId: string) {
    const product = products.find((p) => p.id === productId);
    if (!product) return;

    if (
      !window.confirm(
        "이 상품의 대표·상품·상세 이미지를 모두 삭제할까요?"
      )
    ) {
      return;
    }

    setDeleting(`${productId}-all`);

    try {
      const urlsToDelete = [
        product.mainImage,
        ...product.productImages,
        ...product.detailImages,
      ].filter(Boolean);

      const paths = urlsToDelete
        .map(storagePathFromPublicUrl)
        .filter(Boolean) as string[];

      if (paths.length) {
        const { error: storageError } = await supabase.storage
          .from("piel-products")
          .remove(paths);

        if (storageError) throw storageError;
      }

      const { error } = await supabase
        .from("products")
        .update({
          main_image_url: null,
          product_image_urls: [],
          detail_image_urls: [],
        })
        .eq("id", productId);

      if (error) throw error;

      setProducts((current) =>
        current.map((p) =>
          p.id === productId
            ? {
                ...p,
                mainImage: "",
                productImages: [],
                detailImages: [],
              }
            : p
        )
      );

      setNotice("이 상품의 이미지를 모두 삭제했어요.");
    } catch (error: any) {
      setNotice("이미지 전체 삭제 실패: " + error.message);
    } finally {
      setDeleting(null);
    }
  }

  // 상품 삭제
  async function deleteProduct(id: string) {
    const product = products.find((p) => p.id === id);

    if (
      !product ||
      !window.confirm("상품과 연결된 이미지를 모두 삭제할까요?")
    ) {
      return;
    }

    setDeleting(id);

    try {
      const urlsToDelete = [
        product.mainImage,
        ...product.productImages,
        ...product.detailImages,
      ].filter(Boolean);

      const paths = urlsToDelete
        .map(storagePathFromPublicUrl)
        .filter(Boolean) as string[];

      if (paths.length) {
        const { error: storageError } = await supabase.storage
          .from("piel-products")
          .remove(paths);

        if (storageError) throw storageError;
      }

      const { error } = await supabase
        .from("products")
        .delete()
        .eq("id", id);

      if (error) throw error;

      setProducts((current) =>
        current.filter((p) => p.id !== id)
      );

      setNotice("상품과 연결 이미지가 모두 삭제됐어요.");
    } catch (error: any) {
      setNotice("상품 삭제 실패: " + error.message);
    } finally {
      setDeleting(null);
    }
  }

  // CSV 다운로드
  function exportCsv() {
    const header = [
      "PIEL관리코드",
      "상품명",
      "상품URL",
      "분류",
      "판매가격",
      "소비자가",
      "대표이미지",
      "상품이미지",
      "상세이미지",
    ];

    const rows = products.map((p) => [
      p.code,
      p.name,
      p.url,
      p.category,
      p.salePrice,
      p.consumerPrice,
      p.mainImage,
      p.productImages.join(" | "),
      p.detailImages.join(" | "),
    ]);

    const csv = [header, ...rows]
      .map((row) =>
        row
          .map(
            (v) =>
              `"${String(v).replaceAll('"', '""')}"`
          )
          .join(",")
      )
      .join("\r\n");

    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });

    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");

    a.href = href;
    a.download = "PIEL_상품검수목록.csv";
    a.click();

    URL.revokeObjectURL(href);
    setNotice("상품 검수 CSV를 다운로드했어요.");
  }

  if (checkingAuth) {
    return <main className="shell">PIEL 연결 확인 중...</main>;
  }

  if (!user) {
    return (
      <main className="shell">
        <header className="topbar">
          <a className="brand" href="#">
            PIEL<span>.</span>
          </a>
          <div className="topmeta">PRODUCT MANAGER</div>
        </header>

        <section className="hero">
          <p className="eyebrow">PIEL BACK OFFICE</p>
          <h1>관리자 로그인</h1>
          <p className="sub">
            PIEL 상품관리 시스템에 로그인해 주세요.
          </p>
        </section>

        <section className="panel input-panel">
          <form onSubmit={handleLogin}>
            <label htmlFor="email">관리자 이메일</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="관리자 이메일"
              required
            />

            <label htmlFor="password">비밀번호</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="비밀번호"
              required
            />

            <div className="actions">
              <span className="hint">
                등록된 관리자 계정으로 로그인하세요.
              </span>
              <button type="submit">로그인 →</button>
            </div>
          </form>

          {notice && <p className="notice">{notice}</p>}
        </section>

        <footer>
          PIEL PRODUCT MANAGER · PRIVATE WORKSPACE
        </footer>

        <style jsx>{styles}</style>
      </main>
    );
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#">
          PIEL<span>.</span>
        </a>

        <div className="topmeta">
          PRODUCT MANAGER
          <button className="secondary" onClick={handleLogout}>
            로그아웃
          </button>
        </div>
      </header>

      <section className="hero">
        <p className="eyebrow">PIEL BACK OFFICE</p>
        <h1>
          상품을 모으고,
          <br />
          <em>한곳에서 관리하세요.</em>
        </h1>
        <p className="sub">
          상품 수집부터 이미지 검수, 샵링커 등록 준비까지.
        </p>
      </section>

      {/* 01 상품 URL 수집 */}
      <section className="panel input-panel">
        <div className="section-head">
          <div>
            <p className="eyebrow">01 / COLLECT</p>
            <h2>상품 URL 추가</h2>
          </div>
          <span className="count">{urlList.length} URLs</span>
        </div>

        <label htmlFor="urls">
          네이버 스마트스토어 상품 주소를 줄바꿈으로 구분해 붙여넣어 주세요.
        </label>

        <textarea
          id="urls"
          value={urls}
          onChange={(e) => setUrls(e.target.value)}
          placeholder={
            "https://smartstore.naver.com/...\nhttps://smartstore.naver.com/..."
          }
        />

        <div className="actions">
          <span className="hint">
            등록 후 판매가 자동 조회 및 소비자가 자동 계산을 시도합니다.
          </span>
          <button onClick={addProducts} disabled={loading}>
            {loading ? "조회·저장 중..." : "목록에 추가 →"}
          </button>
        </div>

        {notice && <p className="notice">{notice}</p>}
      </section>

      {/* 02 카페24 상품 */}
      <section className="panel">
        <div className="section-head">
          <div>
            <p className="eyebrow">02 / CAFE24</p>
            <h2>카페24 등록 상품</h2>
          </div>

          <span className="count">
            {cafe24Loading
              ? "LOADING..."
              : `${cafe24Products.length} ITEMS`}
          </span>
        </div>

        <div className="cafe24-actions">
          <span className="hint">
            카페24 상품을 불러온 뒤 PIEL 관리코드를 연결하세요.
          </span>

          <div className="save-actions">
            <button
              className="secondary"
              onClick={loadCafe24Products}
              disabled={cafe24Loading}
            >
              {cafe24Loading ? "불러오는 중..." : "상품 새로고침"}
            </button>

            <button
              onClick={syncCafe24Links}
              disabled={
                cafe24Loading ||
                cafe24Syncing ||
                cafe24Products.length === 0
              }
            >
              {cafe24Syncing
                ? "관리코드 연결 중..."
                : "PIEL 관리코드 연결"}
            </button>
          </div>
        </div>

        {cafe24Loading ? (
          <div className="empty">
            카페24 상품을 불러오는 중...
          </div>
        ) : cafe24Products.length === 0 ? (
          <div className="empty">
            카페24 등록 상품이 없어요.
          </div>
        ) : (
          <div className="product-list">
            {cafe24Products.map((p) => {
              const link = cafe24Links.find(
                (item) =>
                  Number(item.product_no) === Number(p.product_no)
              );

              return (
                <article
                  className="product-card"
                  key={p.product_no}
                >
                  <div className="cafe24-product">
                    {p.list_image && (
                      <img
                        src={p.list_image}
                        alt={p.product_name}
                        className="cafe24-image"
                      />
                    )}

                    <div className="cafe24-info">
                      <strong>{p.product_name}</strong>
                      <p>카페24 상품번호: {p.product_no}</p>
                      <p>판매가: {formatMoney(p.price)}원</p>
                      <p>
                        소비자가: {formatMoney(p.retail_price)}원
                      </p>

                      <p>
                        진열: {p.display === "T" ? "진열함" : "진열 안 함"}
                        {" · "}
                        판매: {p.selling === "T" ? "판매함" : "판매 안 함"}
                      </p>

                      <div className="cafe24-code">
                        {link ? (
                          <>
                            <span>PIEL 관리코드</span>
                            <strong>{link.product_code}</strong>
                          </>
                        ) : (
                          <span className="not-linked">
                            아직 PIEL 관리코드가 연결되지 않았어요.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {notice && <p className="notice">{notice}</p>}
      </section>

      {/* 03 기존 PIEL 상품 검수 목록 */}
      <section className="panel">
        <div className="section-head">
          <div>
            <p className="eyebrow">03 / REVIEW</p>
            <h2>상품 검수 목록</h2>
          </div>
          <span className="count">{products.length} ITEMS</span>
        </div>

        {loading && products.length === 0 ? (
          <div className="empty">상품을 불러오는 중...</div>
        ) : products.length === 0 ? (
          <div className="empty">
            <div className="empty-icon">＋</div>
            <strong>아직 등록된 상품이 없어요.</strong>
            <p>위에 상품 URL을 입력하면 이곳에 저장돼요.</p>
          </div>
        ) : (
          <div className="product-list">
            {products.map((p) => (
              <article className="product-card" key={p.id}>
                <div className="product-card-head">
                  <div>
                    <span className="product-code">
                      {p.code || "관리코드 없음"}
                    </span>
                    <span className="status">
                      {p.status === "collected"
                        ? "수집 대기"
                        : p.status === "price_checked"
                          ? "가격 조회 완료"
                          : p.status}
                    </span>
                  </div>

                  <button
                    className="danger"
                    onClick={() => deleteProduct(p.id)}
                    disabled={deleting === p.id}
                  >
                    상품 삭제
                  </button>
                </div>

                <div className="product-fields">
                  <div>
                    <label>상품명</label>
                    <input
                      value={p.name}
                      onChange={(e) =>
                        updateLocal(p.id, "name", e.target.value)
                      }
                    />
                  </div>

                  <div>
                    <label>분류</label>
                    <select
                      value={p.category}
                      onChange={(e) =>
                        updateLocal(p.id, "category", e.target.value)
                      }
                    >
                      <option>가방/키링</option>
                      <option>가방</option>
                      <option>키링</option>
                      <option>신발</option>
                      <option>의류</option>
                      <option>기타</option>
                    </select>
                  </div>

                  <div>
                    <label>판매가</label>
                    <input
                      inputMode="numeric"
                      value={p.salePrice}
                      placeholder="예: 109000"
                      onChange={(e) => {
                        const value = e.target.value.replace(
                          /[^\d]/g,
                          ""
                        );
                        updateLocal(p.id, "salePrice", value);

                        if (value) {
                          updateLocal(
                            p.id,
                            "consumerPrice",
                            String(
                              suggestedConsumerPrice(Number(value))
                            )
                          );
                        }
                      }}
                    />
                  </div>

                  <div>
                    <label>소비자가</label>
                    <input
                      inputMode="numeric"
                      value={p.consumerPrice}
                      placeholder="자동 계산 / 직접 수정"
                      onChange={(e) =>
                        updateLocal(
                          p.id,
                          "consumerPrice",
                          e.target.value.replace(/[^\d]/g, "")
                        )
                      }
                    />
                  </div>
                </div>

                <a
                  className="source-link"
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  원본 상품 페이지 열기 ↗
                </a>

                <div className="image-section">
                  <div className="image-group">
                    <strong>대표 이미지</strong>

                    {p.mainImage && (
                      <div className="image-with-delete">
                        <img
                          className="main-preview"
                          src={p.mainImage}
                          alt="대표 이미지"
                        />
                        <button
                          className="tiny-danger"
                          onClick={() =>
                            removeImage(p.id, "main", p.mainImage)
                          }
                        >
                          삭제
                        </button>
                      </div>
                    )}

                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        uploadImages(p.id, "main", e.target.files);
                        e.currentTarget.value = "";
                      }}
                    />
                    <small>대표 이미지 1장을 선택해 주세요.</small>
                  </div>

                  <div className="image-group">
                    <strong>
                      상품 이미지 ({p.productImages.length})
                    </strong>

                    <div className="preview-row">
                      {p.productImages.map((src, i) => (
                        <div
                          className="thumb-wrap"
                          key={`${src}-${i}`}
                        >
                          <img
                            src={src}
                            alt={`상품 이미지 ${i + 1}`}
                          />
                          <button
                            className="tiny-danger"
                            onClick={() =>
                              removeImage(p.id, "product", src)
                            }
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>

                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => {
                        uploadImages(
                          p.id,
                          "product",
                          e.target.files
                        );
                        e.currentTarget.value = "";
                      }}
                    />
                    <small>
                      서브 이미지를 여러 장 선택할 수 있어요.
                    </small>
                  </div>

                  <div className="image-group">
                    <strong>
                      상세 이미지 ({p.detailImages.length})
                    </strong>

                    <div className="detail-preview">
                      {p.detailImages.map((src, i) => (
                        <div
                          className="detail-wrap"
                          key={`${src}-${i}`}
                        >
                          <img
                            src={src}
                            alt={`상세 이미지 ${i + 1}`}
                          />
                          <button
                            className="tiny-danger"
                            onClick={() =>
                              removeImage(p.id, "detail", src)
                            }
                          >
                            이 이미지 삭제
                          </button>
                        </div>
                      ))}
                    </div>

                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => {
                        uploadImages(
                          p.id,
                          "detail",
                          e.target.files
                        );
                        e.currentTarget.value = "";
                      }}
                    />
                    <small>
                      상세 페이지 이미지를 여러 장 선택할 수 있어요.
                    </small>
                  </div>
                </div>

                {(uploading?.startsWith(p.id) ||
                  deleting?.startsWith(p.id)) && (
                  <p className="notice">
                    {uploading?.startsWith(p.id)
                      ? "이미지 업로드 중..."
                      : "삭제 처리 중..."}
                  </p>
                )}

                <div className="product-save">
                  <span className="hint">
                    관리코드: {p.code}
                  </span>

                  
<div className="save-actions">
  {/[?&]product_no=\d+/.test(p.url) && (
    <button
      className="secondary"
      onClick={() => collectCafe24Images(p.id)}
      disabled={collectingImages !== null}
    >
      {collectingImages === p.id
        ? "이미지 수집 중..."
        : "카페24 이미지 자동 수집"}
    </button>
  )}

  <button
    className="secondary"
    onClick={() => deleteAllImages(p.id)}
    disabled={deleting === `${p.id}-all`}
  >
    이미지 전체 삭제
  </button>

  <button onClick={() => saveProduct(p.id)}>
    상품 정보 저장
  </button>
</div>

                      disabled={deleting === `${p.id}-all`}
                    >
                      이미지 전체 삭제
                    </button>

                    <button onClick={() => saveProduct(p.id)}>
                      상품 정보 저장
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        <div className="bottom-actions">
          <span className="hint">
            상품 정보와 이미지 주소는 Supabase에 저장됩니다.
          </span>
          <button className="secondary" onClick={exportCsv}>
            검수 목록 CSV 다운로드 ↓
          </button>
        </div>
      </section>

      <footer>
        PIEL PRODUCT MANAGER · PRIVATE WORKSPACE
      </footer>

      <style jsx>{styles}</style>
    </main>
  );
}

const styles = `
  .shell {
    max-width:1100px;
    margin:0 auto;
    padding:34px 28px 60px;
    color:#25231f;
    font-family:Arial,'Noto Sans KR',sans-serif;
  }

  .topbar {
    display:flex;
    justify-content:space-between;
    align-items:center;
    border-bottom:1px solid #e8e6e1;
    padding-bottom:18px;
  }

  .brand {
    color:#25231f;
    font-family:Georgia,serif;
    font-size:27px;
    letter-spacing:2px;
    text-decoration:none;
  }

  .brand span { color:#a17b5b; }

  .topmeta {
    display:flex;
    align-items:center;
    gap:18px;
    color:#999;
    font-size:10px;
    letter-spacing:2px;
  }

  .hero { padding:58px 0 38px; }

  .eyebrow {
    color:#a17b5b;
    font-size:10px;
    letter-spacing:2px;
    margin:0 0 12px;
  }

  .hero h1 {
    font-family:Georgia,'Noto Serif KR',serif;
    font-size:38px;
    font-weight:400;
    line-height:1.35;
    margin:0;
  }

  .hero h1 em {
    color:#a17b5b;
    font-weight:400;
  }

  .sub {
    color:#888;
    font-size:12px;
    margin-top:14px;
  }

  .panel {
    border:1px solid #e8e6e1;
    padding:25px;
    margin-bottom:18px;
    background:#fff;
  }

  .input-panel { background:#fbfaf8; }

  .section-head {
    display:flex;
    justify-content:space-between;
    align-items:center;
    margin-bottom:20px;
  }

  .section-head h2 {
    margin:0;
    font-family:Georgia,'Noto Serif KR',serif;
    font-size:21px;
    font-weight:400;
  }

  .count {
    color:#aaa;
    font-size:10px;
    letter-spacing:1px;
  }

  label {
    display:block;
    font-size:11px;
    color:#777;
    margin:0 0 7px;
  }

  input,select,textarea {
    box-sizing:border-box;
    width:100%;
    border:1px solid #e5e2dc;
    border-radius:3px;
    padding:11px;
    background:#fff;
    color:#333;
    font:12px Arial,'Noto Sans KR',sans-serif;
  }

  textarea {
    min-height:100px;
    resize:vertical;
    line-height:1.7;
    margin-bottom:12px;
  }

  .actions,.bottom-actions {
    display:flex;
    justify-content:space-between;
    align-items:center;
    gap:12px;
  }

  .hint {
    color:#aaa;
    font-size:10px;
  }

  button {
    border:0;
    border-radius:3px;
    background:#282722;
    color:#fff;
    padding:11px 17px;
    font-size:11px;
    cursor:pointer;
  }

  button:disabled {
    opacity:.5;
    cursor:not-allowed;
  }

  .secondary {
    background:#f0eee9;
    color:#555;
  }

  .danger,.tiny-danger {
    background:#f8eeee;
    color:#a34848;
  }

  .notice {
    color:#8a684c;
    font-size:11px;
    margin:14px 0 0;
    line-height:1.6;
  }

  footer {
    text-align:center;
    color:#bbb;
    font-size:9px;
    letter-spacing:2px;
    padding:28px 0;
  }

  .empty {
    text-align:center;
    padding:55px 10px;
    color:#aaa;
    font-size:12px;
  }

  .empty strong {
    display:block;
    color:#555;
    margin-top:10px;
  }

  .empty p { font-size:11px; }

  .empty-icon {
    font-size:28px;
    color:#b18a68;
  }

  .product-list {
    display:grid;
    gap:18px;
  }

  .product-card {
    border:1px solid #e8e6e1;
    padding:22px;
    border-radius:5px;
  }

  .product-card-head {
    display:flex;
    justify-content:space-between;
    align-items:center;
    margin-bottom:18px;
  }

  .product-code {
    font-size:11px;
    letter-spacing:1px;
    color:#9b7656;
    margin-right:12px;
  }

  .status {
    color:#999;
    font-size:10px;
  }

  .product-fields {
    display:grid;
    grid-template-columns:2fr 1fr 1fr 1fr;
    gap:12px;
  }

  .product-fields input,.product-fields select {
    width:100%;
  }

  .source-link {
    display:inline-block;
    margin-top:14px;
    color:#9b7656;
    font-size:11px;
    text-decoration:none;
  }

  .image-section {
    display:grid;
    grid-template-columns:1fr 1fr 1fr;
    gap:14px;
    margin-top:20px;
    padding-top:18px;
    border-top:1px solid #eee;
  }

  .image-group {
    min-width:0;
    display:flex;
    flex-direction:column;
    gap:9px;
  }

  .image-group strong { font-size:12px; }

  .image-group input {
    width:100%;
    font-size:11px;
  }

  .image-group small {
    color:#999;
    font-size:10px;
  }

  .main-preview {
    width:110px;
    height:110px;
    object-fit:contain;
    border:1px solid #eee;
  }

  .image-with-delete {
    display:flex;
    align-items:flex-start;
    gap:8px;
  }

  .preview-row {
    display:flex;
    flex-wrap:wrap;
    gap:8px;
  }

  .thumb-wrap {
    position:relative;
    width:66px;
    height:66px;
  }

  .thumb-wrap img {
    width:66px;
    height:66px;
    object-fit:contain;
    border:1px solid #eee;
  }

  .thumb-wrap .tiny-danger {
    position:absolute;
    top:-6px;
    right:-6px;
    padding:2px 6px;
    border-radius:50%;
  }

  .tiny-danger {
    padding:5px 8px;
    font-size:10px;
  }

  .detail-preview {
    display:flex;
    flex-direction:column;
    gap:9px;
    max-height:260px;
    overflow:auto;
  }

  .detail-wrap {
    display:flex;
    align-items:flex-start;
    gap:8px;
  }

  .detail-wrap img {
    width:min(100%,220px);
    max-height:180px;
    object-fit:contain;
    border:1px solid #eee;
  }

  .product-save {
    display:flex;
    justify-content:space-between;
    align-items:center;
    gap:12px;
    margin-top:20px;
    padding-top:15px;
    border-top:1px solid #eee;
  }

  .save-actions {
    display:flex;
    gap:8px;
  }

  .cafe24-actions {
    display:flex;
    justify-content:space-between;
    align-items:center;
    gap:12px;
    margin-bottom:18px;
  }

  .cafe24-product {
    display:flex;
    align-items:flex-start;
    gap:20px;
  }

  .cafe24-image {
    width:100px;
    height:100px;
    object-fit:contain;
    flex-shrink:0;
  }

  .cafe24-info {
    min-width:0;
  }

  .cafe24-info strong {
    font-size:14px;
  }

  .cafe24-info p {
    color:#888;
    font-size:11px;
    margin:7px 0;
  }

  .cafe24-code {
    display:flex;
    flex-direction:column;
    gap:6px;
    margin-top:12px;
    padding:10px;
    background:#fbfaf8;
    border:1px solid #eee;
  }

  .cafe24-code span {
    color:#999;
    font-size:10px;
  }

  .cafe24-code strong {
    color:#9b7656;
    font-size:12px;
    letter-spacing:1px;
  }

  .cafe24-code .not-linked {
    color:#a34848;
  }

  @media(max-width:700px) {
    .shell {
      padding:20px 14px 40px;
    }

    .hero {
      padding:38px 0 28px;
    }

    .hero h1 { font-size:30px; }

    .panel { padding:17px; }

    .product-fields {
      grid-template-columns:1fr 1fr;
    }

    .image-section {
      grid-template-columns:1fr;
    }

    .product-save {
      align-items:flex-start;
      flex-direction:column;
    }

    .save-actions {
      flex-wrap:wrap;
    }

    .cafe24-actions {
      align-items:flex-start;
      flex-direction:column;
    }

    .cafe24-product {
      gap:12px;
    }

    .cafe24-image {
      width:75px;
      height:75px;
    }
  }
`;
