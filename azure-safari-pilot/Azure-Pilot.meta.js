// ==UserScript==
// @name         Japanese Russian Smart Translator — Azure Pilot
// @namespace    personal.ja-ru-smart-translator
// @version      2.4.4
// @description  v2.4.4 JP-RU — Быстрый параллельный нейропереводчик JP → RU для Safari (Groq LPU + Gemini/Gemma 12-модельный пул, без Azure и без ломки вёрстки)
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
// @connect      api.cognitive.microsofttranslator.com
// @connect      translate.googleapis.com
// @connect      raw.githubusercontent.com
// @updateURL    https://raw.githubusercontent.com/07enzo07-cmd/Japanese-Russian-Smart-Translator/main/azure-safari-pilot/Azure-Pilot.meta.js
// @downloadURL  https://raw.githubusercontent.com/07enzo07-cmd/Japanese-Russian-Smart-Translator/main/azure-safari-pilot/Azure-Pilot.user.js
// ==/UserScript==
