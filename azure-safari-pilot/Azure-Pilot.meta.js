// ==UserScript==
// @name         JP-RU
// @namespace    personal.ja-ru-smart-translator
// @version      2.4.0
// @description  v2.4.0 — Быстрый нейросетевой переводчик JP → RU для Safari (Cerebras + Groq + Gemini, без Azure и без ломки вёрстки)
// @match        *://*/*
// @run-at       document-start
// @inject-into  content
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.xmlHttpRequest
// @grant        GM.addStyle
// @connect      generativelanguage.googleapis.com
// @connect      api.groq.com
// @connect      api.cerebras.ai
// @connect      api.cognitive.microsofttranslator.com
// @connect      translate.googleapis.com
// @connect      raw.githubusercontent.com
// @updateURL    https://raw.githubusercontent.com/07enzo07-cmd/Japanese-Russian-Smart-Translator/main/azure-safari-pilot/Azure-Pilot.meta.js
// @downloadURL  https://raw.githubusercontent.com/07enzo07-cmd/Japanese-Russian-Smart-Translator/main/azure-safari-pilot/Azure-Pilot.user.js
// ==/UserScript==
