# Feature Specification: Edge Security & HIPAA Compliance

## 1. Cloudflare Workers Edge Audit
All traffic passes through an edge worker before touching the API Gateway to enforce DDoS prevention, WAF rules, and PII/PHI filtering.

\`\`\`typescript
export default {
  async fetch(request: Request, env: any): Promise<Response> {
    const clientIP = request.headers.get('CF-Connecting-IP') || '0.0.0.0';

    // 1. Rate Limiting Check (100 requests per minute per IP)
    const rateLimitKey = \`rate-limit:\${clientIP}\`;
    const count = parseInt(await env.KV.get(rateLimitKey) || '0');
    if (count > 100) {
      return new Response('Rate limit exceeded. Please wait.', { status: 429 });
    }
    await env.KV.put(rateLimitKey, (count + 1).toString(), { expirationTtl: 60 });

    // 2. Input Sanitization & WAF
    if (request.method === 'POST' || request.method === 'PUT') {
      const body = await request.clone().text();
      
      // SQL Injection & Path Traversal Prevention
      if (/(\bUNION\b.*\bSELECT\b|--|\.\.\/)/i.test(body)) {
        return new Response('Malicious payload detected.', { status: 400 });
      }

      // HIPAA Pre-Flight Scan: Block unencrypted SSN patterns
      if (/\\b\\d{3}-\\d{2}-\\d{4}\\b/.test(body) && !request.headers.get('X-Encrypted-Payload')) {
        return new Response('Unencrypted sensitive identifiers detected.', { status: 403 });
      }
    }

    // 3. Security Header Forwarding
    const response = await fetch(request);
    const secureHeaders = new Headers(response.headers);
    secureHeaders.set('X-Content-Type-Options', 'nosniff');
    secureHeaders.set('X-Frame-Options', 'DENY');
    secureHeaders.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    secureHeaders.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'");

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: secureHeaders
    });
  }
};
\`\`\`

## 2. Compliance Checklist & Safeguards
- **Encryption in Transit:** Mandatory TLS 1.3 for all public endpoints.
- **Audit Logging:** Every edge rejection and node inference execution logs client IP, timestamp, and payload hash into Cloudflare Analytics Engine and TimescaleDB.
- **Zero-Storage Posture:** Until formal institutional BAAs are executed, session audio and image uploads are held strictly in memory and wiped immediately following response completion.
