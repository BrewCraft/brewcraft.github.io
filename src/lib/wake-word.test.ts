/// <reference types="node" />
import { strict as assert } from "node:assert";
import { describe, test } from "node:test";
import { detectWakeWord } from "./wake-word";

describe("detectWakeWord", () => {
  test("detecta 'Ei BrewCraft' comum", () => {
    const r = detectWakeWord("Ei BrewCraft");
    assert.equal(r.matched, true);
    assert.equal(r.command, "");
  });

  test("detecta variações fonéticas e extrai o comando", () => {
    const r = detectWakeWord("Ei BrewCraft, inicia um timer de 60 minutos para a fervura");
    assert.equal(r.matched, true);
    assert.equal(r.command, "inicia um timer de 60 minutos para a fervura");
  });

  test("detecta 'Ei Brew craft' com hífen/espaço", () => {
    const r = detectWakeWord("Ei Brew craft, para o timer");
    assert.equal(r.matched, true);
    assert.equal(r.command, "para o timer");
  });

  test("detecta 'hey brewcraft'", () => {
    const r = detectWakeWord("hey brewcraft cria uma receita de American Pale Ale");
    assert.equal(r.matched, true);
    assert.equal(r.command, "cria uma receita de American Pale Ale");
  });

  test("detecta 'ok brewcraft'", () => {
    const r = detectWakeWord("ok brewcraft resetar o timer");
    assert.equal(r.matched, true);
    assert.equal(r.command, "resetar o timer");
  });

  test("detecta variações 'brucraft' e 'breucraft'", () => {
    assert.equal(detectWakeWord("ei brucraft que horas são").matched, true);
    assert.equal(detectWakeWord("ei breucraft para a fermentação").matched, true);
    const r = detectWakeWord("ei brucraft, que horas são");
    assert.equal(r.command, "que horas são");
  });

  test("é case-insensitive", () => {
    const r = detectWakeWord("EI BREW CRAFT, ferve por 60 minutos");
    assert.equal(r.matched, true);
    assert.equal(r.command, "ferve por 60 minutos");
  });

  test("não detecta frases sem wake word", () => {
    assert.equal(detectWakeWord("oi tudo bem").matched, false);
    assert.equal(detectWakeWord("como faço uma receita?").matched, false);
    assert.equal(detectWakeWord("").matched, false);
  });
});
