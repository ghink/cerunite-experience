import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSource } from './interaction-harness.mjs'

const { validPlatformAuthorisationLink } = loadSource('apps/account/app/utils/platform-link.ts')

test('WeChat delegation links stay on the configured instance launch page', () => {
  const state = 'a'.repeat(43)
  const api = 'https://api.example.test'
  const path = `/platforms/wechat/launch?state=${state}`
  assert.equal(validPlatformAuthorisationLink(new URL(api + path), 'wechat', api), true)
  assert.equal(
    validPlatformAuthorisationLink(
      new URL('http://localhost:8080' + path),
      'wechat',
      'http://localhost:8080',
    ),
    true,
  )

  for (const url of [
    'https://mp.weixin.qq.com/cgi-bin/componentloginpage',
    'https://attacker.example.test' + path,
    'http://api.example.test' + path,
    'https://user@api.example.test' + path,
    api + path + '#fragment',
    api + path + '&state=' + state,
    api + path + '&redirect=https://attacker.example.test',
    api + path.replace('launch', 'return'),
    api + '/platforms/wechat/launch?state=invalid',
  ])
    assert.equal(validPlatformAuthorisationLink(new URL(url), 'wechat', api), false, url)
})

test('Alipay delegation links retain their fixed HTTPS endpoint', () => {
  assert.equal(
    validPlatformAuthorisationLink(
      new URL('https://openauth.alipay.com/oauth2/appToAppAuth.htm?app_id=fixture'),
      'alipay',
      'https://api.example.test',
    ),
    true,
  )
  assert.equal(
    validPlatformAuthorisationLink(
      new URL('https://openauth.alipay.com/other'),
      'alipay',
      'https://api.example.test',
    ),
    false,
  )
})
