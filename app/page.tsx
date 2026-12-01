
"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";

type Product = {
  id: string;
  url: string;
  name: string;
  category: string;
  supplyPrice: string;
  salePrice: string;
  status: string;
};

type DbProduct = {
  id: string;
  source_url: string;
  product_name: string | null;
  category: string | null;
  purchase_price: number | null;
  sale_price: number | null;
  status: string;
};

function convertProduct(p: DbProduct): Product {
  return {
    id: p.id,
    url: p.source_url,
    name: p.product_name || "상품명 확인 필요",
    category: p.category || "가방/키링",
    supplyPrice: p.purchase_price?.toString() || "",
    salePrice: p.sale_price?.toString() || "",
    status: p.status,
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
    if (user) {
      loadProducts();
    } else {
      setProducts([]);
    }
  }, [user]);

  async function loadProducts() {
    setLoading(true);

    const { data, error } = await supabase
      .from("products")
      .select(
        "id, source_url, product_name, category, purchase_price, sale_price, status"
      )
      .order("created_at", { ascending: false });

    if (error) {
      setNotice("상품 목록을 불러오지 못했어요: " + error.message);
    } else {
      setProducts((data || []).map(convertProduct));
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
      setNotice("http 또는 https로 시작하는 상품 URL을 입력해 주세요.");
      return;
    }

    const invalidCount = urlList.length - valid.length;

    const rows = valid.map((url) => ({
      user_id: user.id,
      source_url: url,
      product_name: "상품명 확인 필요",
      category: "가방/키링",
      status: "collected",
    }));

    setLoading(true);

    const { data, error } = await supabase
      .from("products")
      .insert(rows)
      .select(
        "id, source_url, product_name, category, purchase_price, sale_price, status"
      );

    if (error) {
      setNotice("상품 저장 실패: " + error.message);
    } else {
      const added = (data || []).map(convertProduct);
      setProducts((current) => [...added, ...current]);
      setUrls("");
      setNotice(
        `${added.length}개 상품을 Supabase에 저장했어요.` +
          (invalidCount ? ` 잘못된 주소 ${invalidCount}개는 제외했어요.` : "")
      );
    }

    setLoading(false);
  }

  function updateLocal(id: string, field: keyof Product, value: string) {
    setProducts((current) =>
      current.map((p) => (p.id === id ? { ...p, [field]: value } : p))
    );
  }

  async function saveProduct(
    id: string,
    field: "product_name" | "category" | "purchase_price" | "sale_price",
    value: string
  ) {
    const dbValue =
      field === "purchase_price" || field === "sale_price"
        ? value.trim() === ""
          ? null
          : Number(value.replace(/,/g, ""))
        : value;

    if (
      (field === "purchase_price" || field === "sale_price") &&
      dbValue !== null &&
      (!Number.isInteger(Number(dbValue)) || Number(dbValue) < 0)
    ) {
      setNotice("가격은 0 이상의 숫자로 입력해 주세요.");
      return;
    }

    const { error } = await supabase
      .from("products")
      .update({ [field]: dbValue, updated_at: new Date().toISOString() })
      .eq("id", id);

    if (error) {
      setNotice("수정 저장 실패: " + error.message);
    } else {
      setNotice("상품 정보를 저장했어요.");
    }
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
    if (!products.length) {
      setNotice("먼저 상품을 등록해 주세요.");
      return;
    }

    const header = [
      "상품명",
      "상품URL",
      "분류",
      "공급가격",
      "판매가격",
      "상태",
    ];

    const rows = products.map((p) => [
      p.name,
      p.url,
      p.category,
      p.supplyPrice,
      p.salePrice,
      p.status,
    ]);

    const csv = [header, ...rows]
      .map((row) =>
        row
          .map((v) => `"${String(v).replaceAll('"', '""')}"`)
          .join(",")
      )
      .join("\r\n");

    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });

    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = "piel-products-review.csv";
    a.click();
    URL.revokeObjectURL(href);

    setNotice("검수 목록 CSV를 다운로드했어요.");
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

          {notice && <p className="notice" role="status">{notice}</p>}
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
        <p className="sub">신상마켓 상품 검수부터 샵링커 등록 준비까지.</p>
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
          <span className="hint">등록한 상품은 Supabase에 저장됩니다.</span>
          <button onClick={addProducts} disabled={loading}>
            {loading ? "저장 중..." : "목록에 추가 →"}
          </button>
        </div>

        {notice && <p className="notice" role="status">{notice}</p>}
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
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>상품명</th>
                  <th>분류</th>
                  <th>공급가</th>
                  <th>판매가</th>
                  <th>상태</th>
                  <th>관리</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="product-cell">
                      <input
                        value={p.name}
                        onChange={(e) => updateLocal(p.id, "name", e.target.value)}
                        onBlur={() => saveProduct(p.id, "product_name", p.name)}
                        aria-label="상품명"
                      />
                      <a href={p.url} target="_blank" rel="noreferrer">
                        상품 URL 열기 ↗
                      </a>
                    </td>

                    <td>
                      <select
                        value={p.category}
                        onChange={(e) => {
                          updateLocal(p.id, "category", e.target.value);
                          saveProduct(p.id, "category", e.target.value);
                        }}
                      >
                        <option>가방/키링</option>
                        <option>가방</option>
                        <option>키링</option>
                        <option>신발</option>
                        <option>의류</option>
                        <option>기타</option>
                      </select>
                    </td>

                    <td>
                      <input
                        className="price"
                        inputMode="numeric"
                        placeholder="0"
                        value={p.supplyPrice}
                        onChange={(e) => updateLocal(p.id, "supplyPrice", e.target.value)}
                        onBlur={() => saveProduct(p.id, "purchase_price", p.supplyPrice)}
                      />
                    </td>

                    <td>
                      <input
                        className="price"
                        inputMode="numeric"
                        placeholder="0"
                        value={p.salePrice}
                        onChange={(e) => updateLocal(p.id, "salePrice", e.target.value)}
                        onBlur={() => saveProduct(p.id, "sale_price", p.salePrice)}
                      />
                    </td>

                    <td>
                      <span className="status">
                        {p.status === "collected" ? "수집 대기" : p.status}
                      </span>
                    </td>

                    <td>
                      <button
                        className="secondary"
                        onClick={() => deleteProduct(p.id)}
                      >
                        삭제
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="bottom-actions">
          <span className="hint">상품 정보는 관리자 계정에 연결되어 저장됩니다.</span>
          <button className="secondary" onClick={exportCsv}>
            검수 목록 CSV 다운로드 ↓
          </button>
        </div>
      </section>

      <footer>PIEL PRODUCT MANAGER · PRIVATE WORKSPACE</footer>
    </main>
  );
}
