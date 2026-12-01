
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

const money = (value: string | number) =>
  Number(String(value).replace(/,/g, "")) || 0;

const formatMoney = (value: string | number) =>
  money(String(value)).toLocaleString("ko-KR");

function makeCode() {
  return `PIEL-${Date.now().toString().slice(-8)}`;
}

// 판매가 예시: 59,000원 → 109,000원 / 109,000원 → 299,000원
function suggestedConsumerPrice(sale: number) {
  if (!sale) return 0;
  if (sale < 100000) return 109000;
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

export default function Home() {
  const [user, setUser] = useState<any>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [urls, setUrls] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);

  const urlList = useMemo(
    () => urls.split(/\r?\n/).map((v) => v.trim()).filter(Boolean),
    [urls]
  );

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

  useEffect(() => {
    if (user) loadProducts();
    else setProducts([]);
  }, [user]);

  async function loadProducts() {
    setLoading(true);

    const { data, error } = await supabase
      .from("products")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      setNotice("상품 목록 오류: " + error.message);
    } else {
      setProducts((data || []).map((p: DbProduct) => convertProduct(p)));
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

    const { data, error } = await supabase
      .from("products")
      .insert(rows)
      .select("*");

    if (error) {
      setNotice("상품 저장 실패: " + error.message);
    } else {
      const added = (data || []).map((p: DbProduct) => convertProduct(p));
      setProducts((current) => [...added, ...current]);
      setUrls("");
      setNotice(`${added.length}개 상품을 등록했어요.`);
    }

    setLoading(false);
  }

  function updateLocal(id: string, field: keyof Product, value: string) {
    setProducts((current) =>
      current.map((p) => (p.id === id ? { ...p, [field]: value } : p))
    );
  }

  async function saveProduct(id: string) {
    const p = products.find((item) => item.id === id);
    if (!p) return;

    const sale = p.salePrice.trim() === "" ? null : money(p.salePrice);
    const consumer =
      p.consumerPrice.trim() === "" ? null : money(p.consumerPrice);

    if (
      (sale !== null && (!Number.isInteger(sale) || sale < 0)) ||
      (consumer !== null && (!Number.isInteger(consumer) || consumer < 0))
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
        main_image_url: p.mainImage,
        product_image_urls: p.productImages,
        detail_image_urls: p.detailImages,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    setNotice(error ? "저장 실패: " + error.message : "상품 정보를 저장했어요.");
  }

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

        const safeName = file.name.replace(/[^a-zA-Z0-9가-힣._-]/g, "_");
        const path = `${user.id}/${product.code || product.id}/${kind}/${Date.now()}-${safeName}`;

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

      setProducts((current) =>
        current.map((p) => {
          if (p.id !== productId) return p;

          if (kind === "main") {
            return { ...p, mainImage: uploaded[0] || p.mainImage };
          }

          if (kind === "product") {
            return { ...p, productImages: [...p.productImages, ...uploaded] };
          }

          return { ...p, detailImages: [...p.detailImages, ...uploaded] };
        })
      );

      // 업로드 후 이미지 주소를 즉시 DB에 반영
      const updated =
        kind === "main"
          ? { main_image_url: uploaded[0] }
          : kind === "product"
            ? { product_image_urls: [...product.productImages, ...uploaded] }
            : { detail_image_urls: [...product.detailImages, ...uploaded] };

      const { error: saveError } = await supabase
        .from("products")
        .update(updated)
        .eq("id", productId);

      if (saveError) throw saveError;

      setNotice(`${uploaded.length}개 이미지 업로드 완료!`);
    } catch (error: any) {
      setNotice("이미지 업로드 실패: " + error.message);
    }

    setUploading(null);
  }

  async function deleteProduct(id: string) {
    if (!window.confirm("이 상품을 삭제할까요?")) return;

    const { error } = await supabase.from("products").delete().eq("id", id);

    if (error) {
      setNotice("삭제 실패: " + error.message);
    } else {
      setProducts((current) => current.filter((p) => p.id !== id));
      setNotice("상품을 삭제했어요.");
    }
  }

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
        row.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")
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
          <a className="brand" href="#">PIEL<span>.</span></a>
          <div className="topmeta">PRODUCT MANAGER</div>
        </header>

        <section className="hero">
          <p className="eyebrow">PIEL BACK OFFICE</p>
          <h1>관리자 로그인</h1>
          <p className="sub">PIEL 상품관리 시스템에 로그인해 주세요.</p>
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
              <span className="hint">등록된 관리자 계정으로 로그인하세요.</span>
              <button type="submit">로그인 →</button>
            </div>
          </form>
          {notice && <p className="notice">{notice}</p>}
        </section>
        <footer>PIEL PRODUCT MANAGER · PRIVATE WORKSPACE</footer>
      </main>
    );
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#">PIEL<span>.</span></a>
        <div className="topmeta">
          PRODUCT MANAGER
          <button className="secondary" onClick={handleLogout}>로그아웃</button>
        </div>
      </header>

      <section className="hero">
        <p className="eyebrow">PIEL BACK OFFICE</p>
        <h1>상품을 모으고,<br /><em>한곳에서 관리하세요.</em></h1>
        <p className="sub">상품 수집부터 이미지 검수, 샵링커 등록 준비까지.</p>
      </section>

      <section className="panel input-panel">
        <div className="section-head">
          <div>
            <p className="eyebrow">01 / COLLECT</p>
            <h2>상품 URL 추가</h2>
          </div>
          <span className="count">{urlList.length} URLs</span>
        </div>

        <label htmlFor="urls">상품 주소를 줄바꿈으로 구분해 붙여넣어 주세요.</label>
        <textarea
          id="urls"
          value={urls}
          onChange={(e) => setUrls(e.target.value)}
          placeholder={"https://...\nhttps://...\nhttps://..."}
        />

        <div className="actions">
          <span className="hint">등록 시 PIEL 관리코드가 자동 생성됩니다.</span>
          <button onClick={addProducts} disabled={loading}>
            {loading ? "저장 중..." : "목록에 추가 →"}
          </button>
        </div>
        {notice && <p className="notice">{notice}</p>}
      </section>

      <section className="panel">
        <div className="section-head">
          <div>
            <p className="eyebrow">02 / REVIEW</p>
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
                    <span className="product-code">{p.code || "관리코드 없음"}</span>
                    <span className="status">
                      {p.status === "collected" ? "수집 대기" : p.status}
                    </span>
                  </div>
                  <button className="secondary" onClick={() => deleteProduct(p.id)}>
                    삭제
                  </button>
                </div>

                <div className="product-fields">
                  <div>
                    <label>상품명</label>
                    <input
                      value={p.name}
                      onChange={(e) => updateLocal(p.id, "name", e.target.value)}
                    />
                  </div>

                  <div>
                    <label>분류</label>
                    <select
                      value={p.category}
                      onChange={(e) => updateLocal(p.id, "category", e.target.value)}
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
                        const value = e.target.value.replace(/[^\d]/g, "");
                        updateLocal(p.id, "salePrice", value);
                        if (value) {
                          updateLocal(
                            p.id,
                            "consumerPrice",
                            String(suggestedConsumerPrice(Number(value)))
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
                      placeholder="직접 수정 가능"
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

                <a className="source-link" href={p.url} target="_blank" rel="noreferrer">
                  원본 상품 페이지 열기 ↗
                </a>

                <div className="image-section">
                  <div className="image-group">
                    <strong>대표 이미지</strong>
                    {p.mainImage && <img className="main-preview" src={p.mainImage} alt="대표 이미지" />}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => uploadImages(p.id, "main", e.target.files)}
                    />
                    <small>대표 이미지 1장을 선택해 주세요.</small>
                  </div>

                  <div className="image-group">
                    <strong>상품 이미지</strong>
                    <div className="preview-row">
                      {p.productImages.map((src, i) => (
                        <img key={`${src}-${i}`} src={src} alt={`상품 이미지 ${i + 1}`} />
                      ))}
                    </div>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => uploadImages(p.id, "product", e.target.files)}
                    />
                    <small>서브 이미지를 여러 장 선택할 수 있어요.</small>
                  </div>

                  <div className="image-group">
                    <strong>상세 이미지</strong>
                    <div className="detail-preview">
                      {p.detailImages.map((src, i) => (
                        <img key={`${src}-${i}`} src={src} alt={`상세 이미지 ${i + 1}`} />
                      ))}
                    </div>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => uploadImages(p.id, "detail", e.target.files)}
                    />
                    <small>상세 페이지 이미지를 여러 장 선택할 수 있어요.</small>
                  </div>
                </div>

                {uploading?.startsWith(p.id) && (
                  <p className="notice">이미지 업로드 중...</p>
                )}

                <div className="product-save">
                  <span className="hint">관리코드: {p.code}</span>
                  <button onClick={() => saveProduct(p.id)}>상품 정보 저장</button>
                </div>
              </article>
            ))}
          </div>
        )}

        <div className="bottom-actions">
          <span className="hint">상품 정보와 이미지 주소는 Supabase에 저장됩니다.</span>
          <button className="secondary" onClick={exportCsv}>
            검수 목록 CSV 다운로드 ↓
          </button>
        </div>
      </section>

      <footer>PIEL PRODUCT MANAGER · PRIVATE WORKSPACE</footer>

      <style jsx>{`
        .product-list { display: grid; gap: 18px; }
        .product-card { border: 1px solid #e8e6e1; padding: 22px; border-radius: 5px; }
        .product-card-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:18px; }
        .product-code { font-size:11px; letter-spacing:1px; color:#9b7656; margin-right:12px; }
        .product-fields { display:grid; grid-template-columns:2fr 1fr 1fr 1fr; gap:12px; }
        .product-fields input,.product-fields select { width:100%; border:1px solid #e8e6e1; border-radius:3px; padding:10px; font:12px 'Noto Sans KR',sans-serif; background:white; }
        .source-link { display:inline-block; margin-top:14px; color:#9b7656; font-size:11px; text-decoration:none; }
        .image-section { display:grid; grid-template-columns:1fr 1fr 1fr; gap:14px; margin-top:20px; padding-top:18px; border-top:1px solid #eee; }
        .image-group { min-width:0; display:flex; flex-direction:column; gap:9px; }
        .image-group strong { font-size:12px; }
        .image-group input { width:100%; font-size:11px; }
        .image-group small { color:#999; font-size:10px; }
        .main-preview { width:110px; height:110px; object-fit:contain; border:1px solid #eee; }
        .preview-row { display:flex; flex-wrap:wrap; gap:6px; }
        .preview-row img { width:58px; height:58px; object-fit:contain; border:1px solid #eee; }
        .detail-preview { display:flex; flex-direction:column; gap:6px; max-height:220px; overflow:auto; }
        .detail-preview img { width:100%; max-height:180px; object-fit:contain; border:1px solid #eee; }
        .product-save { display:flex; justify-content:space-between; align-items:center; margin-top:20px; padding-top:15px; border-top:1px solid #eee; }
        @media(max-width:700px) {
          .product-fields { grid-template-columns:1fr 1fr; }
          .image-section { grid-template-columns:1fr; }
          .product-save { align-items:flex-start; flex-direction:column; gap:12px; }
        }
      `}</style>
    </main>
  );
}
