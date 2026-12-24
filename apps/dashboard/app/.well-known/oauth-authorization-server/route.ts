import { publicOrigin } from '../../../lib/studio';

/** RFC 8414: where an app sends the browser to sign in, and where it collects its tokens. */
export function GET(request: Request) {
  const origin = publicOrigin(request.headers);
  return Response.json({
    issuer: origin, authorization_endpoint: `${origin}/auth/authorize`, token_endpoint: `${origin}/auth/token`, registration_endpoint: `${origin}/auth/register`,
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
    // ChatGPT only expects to renew its access when this is listed. Every app can.
    scopes_supported: ['offline_access'], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
  });
}
