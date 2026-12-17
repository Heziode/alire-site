// Lot F4: the Explore pages (/explore.html, /explore/spark.html, /explore/embedded.html). THE one hand-written file of the feature:
// everything else the pages show (counts, lists, orders, the rows of "By target") is computed from the frozen index by
// scripts/lib/explore.mts. Erasable TS (read by the data step, the pages and the tests).
//
// What is written here, and only here:
//  - each topic: the tag that defines it, its title and a one-line blurb for /explore.html;
//  - its ready-made searches: a label and the terms of the query ADDED to the topic tag (the query string is built with
//    serializeQuery, never by hand; its count is computed). No tag is categorised: a preset only combines existing tags and qualifiers;
//  - the target tags of Embedded (owner decision, lot F4: the only hand-written list of tags): a tag, a label and a detail line. Which
//    crates each row holds, its count and the order of the rows are computed; a row with fewer than TARGET_MIN crates is not shown.
// To add a target: one line in EMBEDDED_TARGETS (the tag as it occurs in the index, lower case). tests/unit/explore.test.mts checks the file.
import type { SortKey } from './search/grammar.ts';

export type ExploreTopicId = 'spark' | 'embedded';

/** The terms a preset adds to the topic tag (each optional): tags, `is:` flags, a `sort:`. */
export interface ExplorePresetConfig {
  label: string;
  tags?: string[];
  is?: string[];
  sort?: SortKey;
}

export interface ExploreTargetConfig {
  /** The tag (lower case, as in the index). */
  tag: string;
  /** The name of the target ("RP2040"). */
  label: string;
  /** One line under it ("Raspberry Pi Pico"). */
  detail: string;
}

export interface ExploreTopicConfig {
  id: ExploreTopicId;
  /** The tag that defines the topic: a crate belongs to it when its manifest carries the tag. */
  tag: string;
  /** The h1 and the name of the topic ("SPARK crates"). */
  title: string;
  /** Short name (the switch between the Explore pages, the breadcrumb). */
  short: string;
  /** One sentence for /explore.html. */
  blurb: string;
  presets: ExplorePresetConfig[];
  /** The rows of the block "By target" (Embedded only); null = no such block. */
  targets: readonly ExploreTargetConfig[] | null;
}

/** Target tags of Embedded (the mockup's list, ux-analysis/themes-r5/explore-mockup/embedded.html). Order here = tie-break only. */
export const EMBEDDED_TARGETS: readonly ExploreTargetConfig[] = [
  { tag: 'rp2040', label: 'RP2040', detail: 'Raspberry Pi Pico' },
  { tag: 'esp32', label: 'ESP32', detail: 'Espressif, ESP-IDF' },
  { tag: 'stm32', label: 'STM32', detail: 'ST Microelectronics' },
  { tag: 'atsam3x8e', label: 'SAM3X8E', detail: 'Arduino Due' },
  { tag: 'arm64', label: 'Arm64 boards', detail: 'Raspberry Pi 3–5, MuntsOS' },
  { tag: 'avr', label: 'AVR', detail: '8-bit Microchip' },
  { tag: 'nrf51', label: 'nRF51', detail: 'Nordic, micro:bit' },
  { tag: 'riscv', label: 'RISC-V', detail: 'RISC-V cores' },
  { tag: 'samd51', label: 'SAMD51', detail: 'Microchip Cortex-M4' },
];

export const EXPLORE_TOPICS: readonly ExploreTopicConfig[] = [
  {
    id: 'spark',
    tag: 'spark',
    title: 'SPARK crates',
    short: 'SPARK',
    blurb: 'Crates whose maintainers tag them #spark: Ada written for formal verification, from cryptography to embedded drivers.',
    presets: [
      { label: 'Most used first', sort: 'dependents' },
      { label: 'Newest releases first', sort: 'updated' },
      { label: 'Libraries only', is: ['library'] },
      { label: 'Programs and demos', is: ['executable'] },
      { label: 'For microcontrollers', tags: ['embedded'] },
      { label: 'Cryptography', tags: ['cryptography'] },
      { label: 'Marked as verified', tags: ['verified'] },
      { label: 'No standard runtime', tags: ['nostd'] },
    ],
    targets: null,
  },
  {
    id: 'embedded',
    tag: 'embedded',
    title: 'Embedded Ada',
    short: 'Embedded',
    blurb: 'Crates tagged #embedded: runtimes, board support, drivers and bare-metal libraries, by target.',
    presets: [
      { label: 'Most used first', sort: 'dependents' },
      { label: 'Newest releases first', sort: 'updated' },
      { label: 'Bare-metal, no OS', tags: ['nostd'] },
      { label: 'Runtimes', tags: ['runtime'] },
      { label: 'Board support packages', tags: ['bsp'] },
      { label: 'Also tagged #spark', tags: ['spark'] }, // not "Proved with SPARK" (mockup): a tag is a declaration, never a proof (tools/lint-claims.mjs)
      { label: 'Examples and demos', is: ['executable'] },
      { label: 'Drivers: I²C', tags: ['i2c'] },
    ],
    targets: EMBEDDED_TARGETS,
  },
];

export const exploreTopic = (id: string): ExploreTopicConfig | undefined => EXPLORE_TOPICS.find((t) => t.id === id);
