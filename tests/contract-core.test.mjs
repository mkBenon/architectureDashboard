import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyFixtureToParsedCurl,
  assertPublicHttpTarget,
  buildRunResult,
  compareOpenApiDocuments,
  isPrivateOrReservedIp,
  parseCurl,
} from "../contract-core.mjs";

describe("contract core", () => {
  it("parses curl method, URL, headers, body, and masks sensitive headers", () => {
    const parsed = parseCurl(
      `curl -X POST "https://preprod.example/api/customerOrders" -H "Authorization: Bearer secret" -H "Content-Type: application/json" -d '{"customerId":"CUST-001"}'`,
    );

    assert.equal(parsed.method, "POST");
    assert.equal(parsed.url, "https://preprod.example/api/customerOrders");
    assert.equal(parsed.headers["Content-Type"], "application/json");
    assert.equal(parsed.maskedHeaders.Authorization, "******");
    assert.equal(parsed.body, '{"customerId":"CUST-001"}');
  });

  it("applies JSON fixture headers, query params, and body to parsed curl", () => {
    const parsed = parseCurl(`curl "https://preprod.example/api/customerOrders" -H "Authorization: Bearer secret"`);
    const request = applyFixtureToParsedCurl(parsed, {
      body: { customerId: "CUST-001" },
      headers: { "X-Correlation-Id": "test-1" },
      query: { scenario: 201 },
    });

    assert.equal(request.method, "POST");
    assert.equal(request.url, "https://preprod.example/api/customerOrders?scenario=201");
    assert.equal(request.headers["X-Correlation-Id"], "test-1");
    assert.equal(request.headers["Content-Type"], "application/json");
    assert.equal(request.body, '{"customerId":"CUST-001"}');
  });

  it("ignores OpenAPI server URL differences and detects response schema mismatch", () => {
    const baseOperation = {
      post: {
        requestBody: {
          content: {
            "application/json": {
              schema: { type: "object", properties: { customerId: { type: "string" } } },
            },
          },
        },
        responses: {
          "201": {
            content: {
              "application/json": {
                schema: { type: "object", properties: { orderId: { type: "string" } } },
              },
            },
          },
        },
      },
    };

    const preprod = {
      openapi: "3.0.3",
      servers: [{ url: "https://preprod.example" }],
      paths: { "/customerOrders": baseOperation },
    };
    const prod = {
      openapi: "3.0.3",
      servers: [{ url: "https://prod.example" }],
      paths: {
        "/customerOrders": {
          post: {
            ...baseOperation.post,
            responses: {
              "201": {
                content: {
                  "application/json": {
                    schema: { type: "object", properties: { status: { type: "string" } } },
                  },
                },
              },
            },
          },
        },
      },
    };

    const result = compareOpenApiDocuments(preprod, prod);

    assert.equal(result.parityStatus, "mismatch");
    assert.deepEqual(result.mismatches, ["POST /customerOrders response 201 schema differs."]);
  });

  it("builds pass/fail assertion details from status and response text", () => {
    const result = buildRunResult({
      actualStatus: 400,
      durationMs: 12,
      fixture: {
        assertions: { responseContains: ["VALIDATION_ERROR"], status: 400 },
      },
      request: { maskedHeaders: {}, url: "https://example.test" },
      responseText: '{"code":"VALIDATION_ERROR"}',
    });

    assert.equal(result.pass, true);
    assert.equal(result.actualStatus, 400);
    assert.deepEqual(result.failedAssertions, []);
  });

  it("flags private, loopback, link-local, and metadata addresses as reserved", () => {
    for (const blocked of ["127.0.0.1", "10.1.2.3", "172.16.0.5", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1"]) {
      assert.equal(isPrivateOrReservedIp(blocked), true, `${blocked} should be reserved`);
    }
    for (const allowed of ["8.8.8.8", "1.1.1.1", "52.10.20.30", "2606:4700:4700::1111"]) {
      assert.equal(isPrivateOrReservedIp(allowed), false, `${allowed} should be public`);
    }
  });

  it("rejects non-http schemes and private IP literals as contract targets", () => {
    assert.throws(() => assertPublicHttpTarget("file:///etc/passwd"), /http and https/i);
    assert.throws(() => assertPublicHttpTarget("http://169.254.169.254/latest/meta-data"), /private or reserved/i);
    assert.throws(() => assertPublicHttpTarget("http://127.0.0.1:5174/api"), /private or reserved/i);
    assert.deepEqual(assertPublicHttpTarget("https://preprod.example.mtn/api/customerOrders"), {
      hostname: "preprod.example.mtn",
    });
    assert.deepEqual(assertPublicHttpTarget("http://127.0.0.1:5174/api", { allowPrivateHosts: true }), {
      hostname: "127.0.0.1",
    });
  });
});
