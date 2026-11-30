---
layout: home
markdownStyles: false
titleTemplate: false
title: AgentPolyfill
description: "Host-by-host support for MCP Events, Skills, Server Cards, Apps and Tasks, plus ARD discovery and A2A delegation."
hero:
  name: AgentPolyfill
  text: Polyfills for agent protocols
  tagline: Run background tasks, load publisher skills, watch for events and delegate to other agents from your chat.
  image:
    light: /mark-light.svg
    dark: /mark-dark.svg
    alt: ""
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: GitHub
      link: https://github.com/idosal/AgentPolyfill
    - theme: alt
      text: Security
      link: /guide/security
---

<div class="ap-home"><div class="wrap">

<section aria-label="Plugin demonstrations">
  <LaunchVideo />
</section>

<section>
  <h2>The polyfills</h2>
  <p class="lede">Choose a feature for setup instructions and a recorded example, or <a href="/guide/introduction#the-polyfills">compare support by host</a>.</p>
  <PolyfillCards />
  <h3 class="beyond">Beyond MCP</h3>
  <PolyfillCards group="beyond" />
  <p class="closing"><a href="/guide/build-a-polyfill">Build a polyfill</a> · <a href="/guide/community">Community plugins</a> · <a href="/guide/spec-authors">Conformance results</a></p>
</section>

</div></div>
