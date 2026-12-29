/**
 * Self-signed certificate for shop.example.com, used by the TLS task.
 *
 * LAB USE ONLY. The private key is public on purpose: nothing trusts this
 * certificate, so do not use it outside the lab.
 *
 * It is a fixed, real X.509 pair because `kubectl create secret tls` parses the
 * files, and because the grader compares the Secret with LAB_TLS_CRT in both the
 * simulator and local clusters. To replace it, paste in the output of:
 *
 *   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 36500 \
 *     -subj "/O=CKNE Lab/CN=shop.example.com" \
 *     -addext "subjectAltName=DNS:shop.example.com" -keyout tls.key -out tls.crt
 */
export const LAB_TLS_CRT = `-----BEGIN CERTIFICATE-----
MIIBrzCCAVWgAwIBAgIUECzW20kPvDzwR2B97AF9t2xA0RwwCgYIKoZIzj0EAwIw
LjERMA8GA1UECgwIQ0tORSBMYWIxGTAXBgNVBAMMEHNob3AuZXhhbXBsZS5jb20w
IBcNMjYxMjI5MTQwMTIzWhgPMjEyNjEyMDUxNDAxMjNaMC4xETAPBgNVBAoMCENL
TkUgTGFiMRkwFwYDVQQDDBBzaG9wLmV4YW1wbGUuY29tMFkwEwYHKoZIzj0CAQYI
KoZIzj0DAQcDQgAE3KrARK9TQN/sRpkZUR7twJEeCnoDBJ+YsTxrM6/4RbkaY97v
p/bemgG3qSpVO1Ne++n87BKWlYEnMDdQWO0DfqNPME0wHQYDVR0OBBYEFGI88Yrw
Q+CLSzhRrO78bHqiX+g0MA8GA1UdEwEB/wQFMAMBAf8wGwYDVR0RBBQwEoIQc2hv
cC5leGFtcGxlLmNvbTAKBggqhkjOPQQDAgNIADBFAiEA2D9vxmEm0b/iwnk0VYll
asXOvFP4iwfNWx7lGqPMtsQCIENrGotFr6Jyy6IZYU2k1rqSEaVSCg7n7zXYea+9
djOB
-----END CERTIFICATE-----
`;

export const LAB_TLS_KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgbNWMxbdDhsb9TnYu
jxFiAIrvwO0jWzLunJQdnBPFg+mhRANCAATcqsBEr1NA3+xGmRlRHu3AkR4KegME
n5ixPGszr/hFuRpj3u+n9t6aAbepKlU7U1776fzsEpaVgScwN1BY7QN+
-----END PRIVATE KEY-----
`;
