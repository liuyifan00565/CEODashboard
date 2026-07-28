<!-- Update time: 2026-07-27 CST | Update content: Added the live current-customer dashboard, server-side upstream proxy, and field contract. -->

# Current Customer Dashboard

## Purpose

The dashboard navigation includes a separate `当前客户` page. It is intentionally distinct from:

- `客户概览`, which merges customer, trial, payment, and refund facts from the local PostgreSQL database.
- `算力用量分析`, which reads the latest completed synchronized compute snapshot from PostgreSQL.

`当前客户` reads the customer-management system live so operators can see its current customer records without waiting for the daily compute sync.

## Configuration and security boundary

The Node service reads these runtime variables:

```text
COMPUTE_API_BASE_URL
COMPUTE_API_TOKEN
CURRENT_CUSTOMER_LIST_PATH
```

`CURRENT_CUSTOMER_LIST_PATH` is optional and defaults to:

```text
/api/v1/customer-management/get-list
```

The configured base URL may already include `/csrc`; the server joins the base and path without duplicating that segment. The token is sent upstream as the raw `x-token` request header. It remains server-only and must not use a `VITE_` prefix.

The browser calls the authenticated local endpoint:

```text
GET /api/current-customers
```

The local route accepts `page`, `pageSize`, `searchField`, `query`, `level`, and `sortType`, converts them to the upstream POST body, and caps `pageSize` at 100. It returns normalized customer rows and never returns the upstream token.

## Upstream request

The upstream customer list is queried with:

```text
POST /api/v1/customer-management/get-list
Content-Type: application/json
x-token: <server runtime token>
```

Request fields:

```json
{
  "page": 1,
  "page_size": 50,
  "search_nick_name": "",
  "search_phone": "",
  "search_user_name": "",
  "search_shop_name": "",
  "sales_manager": "",
  "customer_manager": "",
  "industry_category": "",
  "company_name": "",
  "level": 0,
  "sort_type": 1
}
```

Only the selected search field receives the user-entered query. Page size, version, and sorting values are normalized on the server.

## Displayed fields

The table mirrors the current customer-management list:

- 负责人、企业、行业类目、账号类型
- 销售负责人、客成负责人、关联账号
- 算力余额、昨日算力用量、近 7 日算力用量、较前日变化
- 开通时间、手机号、状态、备注、服务到期日期

Remarks are reduced to plain text before being returned to the browser. Images are represented as `[图片]`.

## KPI scope

The first KPI, `符合条件客户`, is the upstream filtered total.

The remaining KPIs are explicitly page-scoped:

- 本页正常客户
- 本页待关注
- 本页算力余额
- 本页近 7 日用量

They must not be described as whole-population totals because the upstream result is paginated.
