/**
 * What the situation catalogue must cover (testing.md, "Situation
 * catalogue"). The catalogue is not chosen by hand: every item here is a
 * boundary the product relies on, an input on the form, or an entry on a
 * list HMRC or CATO publishes of what micro-companies actually have, and
 * `src/ui/situations.test.ts` fails while any item has neither a situation
 * covering it nor a note in `NOT_NEEDED` saying why none is needed.
 *
 * The repo's own inventories are read live, so a new refusal class,
 * exclusion line, question answer, scope fact or statutory figure is a new
 * item at once. The form's inputs are read from the rendered form by the
 * test itself (`field:` items). The external lists are transcribed with
 * their source, and re-read when the page changes.
 */

import { readFileSync } from "node:fs";
import {
  CASC_EXCLUSIONS,
  EQUIPMENT_EXCLUSIONS,
  LOAN_EXCLUSIONS,
  PROPERTY_EXCLUSIONS,
  RETURN_EXCLUSIONS,
  SITUATION_EXCLUSIONS,
} from "../engine/exclusions.ts";
import { BRIGHT_LINES } from "../testing/brightLines.ts";
import { QUESTION_CONTRACTS } from "../testing/questionContracts.ts";
import { SCOPE_FACTS } from "./questionPlacement.ts";
import { SCOPE_REFUSAL_CLASS_IDS } from "./scopeRefusalClasses.ts";

export interface InventoryItem {
  id: string;
  /** Where the item comes from: a file, or a page with its URL. */
  origin: string;
  text: string;
}

/** A bright line is covered from both sides: a situation just inside it and one just outside. */
const SIDES = ["inside", "outside"] as const;
const sided = (id: string, origin: string, text: string): InventoryItem[] =>
  SIDES.map((side) => ({ id: `${id}/${side}`, origin, text: `${text} (${side})` }));

/** 1. Boundaries: refusal classes, exclusion lines, question answers, scope facts, statutory figures, and the lines HMRC defines (kind 4). */
export function boundaryInventory(): InventoryItem[] {
  const items: InventoryItem[] = [];
  for (const id of SCOPE_REFUSAL_CLASS_IDS) items.push(...sided(`refusal:${id}`, "src/guards/scopeRefusalClasses.ts", id));
  const lists = { SITUATION_EXCLUSIONS, PROPERTY_EXCLUSIONS, EQUIPMENT_EXCLUSIONS, LOAN_EXCLUSIONS, RETURN_EXCLUSIONS, CASC_EXCLUSIONS };
  for (const [list, exclusions] of Object.entries(lists)) {
    for (const x of exclusions) items.push(...sided(`exclusion:${list}.${x.id}`, "src/engine/exclusions.ts", x.text));
  }
  for (const contract of QUESTION_CONTRACTS) {
    for (const answer of contract.answers) {
      items.push({ id: `question:${contract.key}=${String(answer.ui)}`, origin: "src/testing/questionContracts.ts", text: `${contract.key} answered ${String(answer.ui)}` });
    }
  }
  for (const fact of SCOPE_FACTS) {
    if (fact.refuses.length > 0) items.push(...sided(`placement:${fact.id}`, "src/guards/questionPlacement.ts", fact.situation));
    else items.push({ id: `placement:${fact.id}`, origin: "src/guards/questionPlacement.ts", text: fact.situation });
  }
  for (const figure of statutoryFigures()) items.push(...sided(`figure:${figure}`, "architecture.md §3.1, Statutory figures", figure));
  for (const line of BRIGHT_LINES) items.push(...sided(`line:${line.id}`, `src/testing/brightLines.ts (${line.source})`, line.definition));
  return items;
}

/** The first cell of each row of architecture.md's statutory-figures table. */
export function statutoryFigures(): string[] {
  const text = readFileSync("architecture.md", "utf8");
  const start = text.indexOf("| Constant | Value | Source (legislation) | Checked |");
  if (start < 0) throw new Error("architecture.md: the statutory-figures table has moved");
  const rows: string[] = [];
  for (const line of text.slice(start).split("\n").slice(2)) {
    if (!line.startsWith("|")) break;
    rows.push(line.split("|")[1]!.trim().replaceAll("`", ""));
  }
  return rows;
}

const PLANT = "https://www.gov.uk/capital-allowances/what-you-can-claim-on";
const CARS = "https://www.gov.uk/capital-allowances/business-cars";
const POOLS = "https://www.gov.uk/work-out-capital-allowances/rates-and-pools";
const AIA = "https://www.gov.uk/capital-allowances/annual-investment-allowance";
const EXPENSES = "https://www.gov.uk/expenses-if-youre-self-employed";
const LIST_A = "https://www.legislation.gov.uk/ukpga/2001/2/section/21";
const LIST_C = "https://www.legislation.gov.uk/ukpga/2001/2/section/23";
const CATO = "cato-comparison.md, 'What CATO was' and 'Where CATO did more' [ELIG], [MAP]";

const list = (prefix: string, origin: string, entries: [string, string][]): InventoryItem[] =>
  entries.map(([id, text]) => ({ id: `${prefix}:${id}`, origin, text }));

/**
 * 3. HMRC's and CATO's lists of what micro-companies have, read 2026-12-07.
 * The expenses page is written for the self-employed; its categories are
 * the ones a company's bookkeeping uses too, and its "can't claim" lines
 * are the disallowables.
 */
export const EXTERNAL_INVENTORY: readonly InventoryItem[] = [
  ...list("plant", PLANT, [
    ["kept-for-use", "Items kept to use in the business, including cars"],
    ["demolition", "Costs of demolishing plant and machinery"],
    ["integral-features", "Integral features (parts of a building)"],
    ["fitted-kitchen", "Fixtures: fitted kitchens"],
    ["bathroom-suite", "Fixtures: bathroom suites"],
    ["fire-alarm-cctv", "Fixtures: fire alarm and CCTV systems"],
    ["alteration-for-plant", "Alterations to a building to install plant or machinery (not repairs)"],
    ["not-leased", "Cannot claim: things you lease (unless hire purchase)"],
    ["not-entertainment", "Cannot claim: items used only for business entertainment"],
    ["not-land", "Cannot claim: land"],
    ["not-structures", "Cannot claim: structures (bridges, roads, docks)"],
    ["not-buildings", "Cannot claim: buildings, including doors, gates, shutters, mains water and gas"],
  ]),
  ...list("integral", POOLS, [
    ["lifts", "Lifts, escalators and moving walkways"],
    ["heating", "Space and water heating"],
    ["air-conditioning", "Air-conditioning and air cooling"],
    ["water", "Hot and cold water systems"],
    ["electrical", "Electrical systems, including lighting"],
    ["solar-shading", "External solar shading"],
  ]),
  ...list("pool", POOLS, [
    ["long-life", "Special rate: items with a long life (25 years or more)"],
    ["solar-panels", "Special rate: solar panels"],
    ["thermal-insulation", "Special rate: thermal insulation added to a building"],
    ["short-life", "Single asset pool: short-life assets, by election"],
  ]),
  ...list("car", CARS, [
    ["is-car", "A car: suitable for private use, not built to carry goods"],
    ["motorcycle", "Not a car: motorcycles"],
    ["van", "Not a car: lorries, vans and trucks"],
    ["new-zero-emission", "From April 2021: new, unused, zero-emission: 100% first-year allowance"],
    ["second-hand-electric", "From April 2021: second-hand electric: main rate"],
    ["up-to-50", "From April 2021: 50g/km or less: main rate"],
    ["over-50", "From April 2021: over 50g/km: special rate"],
    ["no-emissions-figure", "No emissions figure: special rate"],
  ]),
  ...list("aia", AIA, [
    ["owned-before", "No AIA: items owned for another reason before being used in the business"],
    ["gift", "No AIA: items given to the business"],
  ]),
  ...list("expense", EXPENSES, [
    ["stationery", "Office: stationery"],
    ["phone-internet", "Office: phone, mobile and internet bills, postage, printing"],
    ["software", "Office: software used for under two years, or on subscription"],
    ["premises-rent", "Premises: rent for business premises"],
    ["rates-utilities", "Premises: business and water rates, utility bills"],
    ["property-insurance", "Premises: property insurance, security"],
    ["home-office", "Premises: the business part of using home as an office"],
    ["repairs", "Repairs and maintenance of premises and equipment"],
    ["vehicle-running", "Travel: vehicle insurance, repairs, servicing, fuel, parking, vehicle tax"],
    ["vehicle-hire", "Travel: hire charges"],
    ["fares-hotels", "Travel: train, bus, air and taxi fares, hotel rooms, meals on overnight trips"],
    ["not-fines", "Can't claim: fines or penalty charges"],
    ["not-home-to-work", "Can't claim: travel between home and work"],
    ["uniform", "Clothing: uniforms, protective and specialist clothing"],
    ["not-everyday-clothing", "Can't claim: everyday clothing"],
    ["salaries", "Staff: salaries, bonuses, pensions, benefits"],
    ["subcontractors", "Staff: agency fees and subcontractors"],
    ["employer-nic", "Staff: employer's National Insurance"],
    ["not-domestic-help", "Can't claim: carers or domestic help, such as nannies"],
    ["stock", "Things bought to sell on: stock, raw materials"],
    ["insurance-bank", "Financial: insurance, bank charges"],
    ["website", "Advertising or marketing: website costs"],
    ["subscriptions", "Subscriptions: trade or professional journals"],
    ["training", "Training courses: refresher courses"],
  ]),
  ...list("listA", LIST_A, [
    ["walls-doors-windows", "Walls, floors, ceilings, doors, gates, shutters, windows and stairs"],
    ["mains-services", "Mains services and systems for water, electricity and gas"],
    ["waste", "Waste disposal systems"],
    ["drainage", "Sewerage and drainage systems"],
    ["lift-shafts", "Shafts or structures for lifts and escalators"],
    ["fire-safety", "Fire safety systems"],
  ]),
  ...list("listC", LIST_C, [
    ["1", "Machinery"], ["2", "Gas and sewerage systems mainly for the trade"],
    ["4", "Manufacturing, storage and display equipment; counters, checkouts"],
    ["5", "Cookers, washing machines, fridges, sinks, sanitary ware, furniture and furnishings"],
    ["6", "Hoists"], ["7", "Sound insulation mainly for the trade"],
    ["8", "Computer, telecommunication and surveillance systems, including wiring"],
    ["9", "Refrigeration or cooling equipment"], ["10", "Fire alarms, sprinklers"],
    ["11", "Burglar alarm systems"], ["12", "Safes"], ["13", "Moveable partition walls"],
    ["14", "Decorative assets in a hotel or restaurant"], ["15", "Advertising hoardings, signs and displays"],
    ["16", "Swimming pools"], ["17", "Controlled-environment glasshouses"], ["18", "Cold stores"],
    ["19", "Caravans for holiday letting"], ["20", "Aircraft-engine test buildings"],
    ["21", "Moveable buildings"], ["22", "Alteration of land to install plant"], ["23", "Dry docks"],
    ["24", "Jetties carrying plant"], ["25", "Pipelines, utility ducts and tunnels"],
    ["26", "Floodlight towers"], ["27", "Water-treatment and service reservoirs"],
    ["28", "Silos and storage tanks"], ["29", "Slurry pits, silage clamps"], ["30", "Fish tanks and ponds"],
    ["31", "Rails, sleepers and ballast"], ["32", "Amusement-ride structures"], ["33", "Fixed zoo cages"],
  ]),
  ...list("cato", CATO, [
    ["adjust-depreciation", "Adjustment: depreciation"],
    ["adjust-entertaining", "Adjustment: disallowable entertaining"],
    ["adjust-donations", "Adjustment: donations"],
    ["adjust-legal", "Adjustment: legal and professional fees"],
    ["adjust-disposal-loss", "Adjustment: net losses on the sale of fixed assets"],
    ["adjust-fines", "Adjustment: penalties and fines"],
    ["adjust-unpaid-remuneration", "Adjustment: unpaid employees' remuneration"],
    ["relief-brought-forward", "Relief: trading losses brought forward"],
    ["relief-same-period", "Relief: losses set against the same period"],
    ["relief-carry-back", "Relief: losses carried back"],
    ["limit-turnover", "Eligibility: turnover up to £632,000"],
    ["no-audit", "Eligibility: no audit requirement"],
    ["no-group", "Eligibility: not in a group"],
    ["uk-registered", "Eligibility: UK-registered"],
    ["not-liquidation", "Eligibility: not in liquidation"],
    ["twelve-directors", "Eligibility: no more than 12 directors"],
    ["excluded-types", "Excluded: insurance and investment companies, credit unions, property management companies, mutual concerns"],
    ["single-trade", "Condition: income from the profits of a single UK trade"],
    ["property-pages", "Property pages: gross property income up to £5,200"],
    ["ct600a", "CT600A loans to participators"],
    ["grassroots", "Grassroots sports relief"],
    ["ct600j", "CT600J avoidance-scheme references"],
    ["ct600e", "CT600E for community amateur sports clubs"],
  ]),
];

/**
 * Items no situation walks, each with the reason. A reason must say why a
 * real owner's situation cannot be misrouted there, not that it is rare.
 */
export const NOT_NEEDED: Readonly<Record<string, string>> = {
  "figure:fyParams().specialPoolWdaRate/outside":
    "6% in every financial year CTY files (FY2023 onward; FY_TABLE), so no period meets another special rate. Add the situation when a year's rate changes.",
  "line:car.fyaLastDay/outside":
    "The same date as figure:ZERO_EMISSION_CAR_FYA_LAST_DAY/outside: a car bought after 31 March 2027 is in a period that has not ended on 2026-12-07. Add the situation with that one.",
  "figure:ZERO_EMISSION_CAR_FYA_LAST_DAY/outside":
    "A car bought after 31 March 2027 falls in a period that has not ended on 2026-12-07, so nothing can be filed for it yet; outside the date it is an ordinary car in the main pool, the routing car-at-50g and second-hand-electric-car walk. Add the situation when a period ending after that date becomes fileable.",
  "pool:long-life":
    "Long-life treatment starts above £100,000 of such spending a year (CAA 2001 s99), and the AIA covers long-life assets anyway (s38A): what a micro-company buys to last 25 years is typed on the Equipment card like machine, and takes the same box.",
  "pool:short-life":
    "An election (CAA 2001 s85), not a kind of thing bought: nothing the owner types changes with it, and with the AIA relieving the whole cost there is nothing left to pool.",
  "listA:waste":
    "Part of the building (CAA 2001 s21 List A), like the walls in building-alteration: the owner types the builder's bill under Repairs and maintenance and, as the expenses card says of improvements, in its not-allowable column too.",
  "listA:drainage":
    "Part of the building (CAA 2001 s21 List A), like the walls in building-alteration: the owner types the builder's bill under Repairs and maintenance and, as the expenses card says of improvements, in its not-allowable column too.",
  "listA:fire-safety":
    "Part of the building (CAA 2001 s21 List A), like the walls in building-alteration: the owner types the builder's bill under Repairs and maintenance and, as the expenses card says of improvements, in its not-allowable column too. Fire alarms and sprinklers are List C item 10, walked in network-cabling.",
  "listA:lift-shafts":
    "Built with the lift (situation lift): the shaft is building work, typed with the builder's bill like building-alteration.",
  "listC:7":
    "Sound insulation goes where the expenses card sends roof-insulation's thermal insulation: Equipment bought this period, as plant (List C item 7).",
  "cato:not-liquidation":
    "Once a winding-up starts, the liquidator, not the owner, runs the company and files its returns; no owner is at the form, so there is no owner's situation to misroute.",
  "field:company.name":
    "Copied from the register: the owner's only choice is what the certificate says, not where a fact belongs. Its format is the validator's (src/engine/formatLimits.test.ts).",
  "field:company.registrationNumber":
    "Copied from the register: the owner's only choice is what the certificate says. Its format is the validator's (src/engine/formatLimits.test.ts).",
  "field:company.utr":
    "Copied from HMRC's letter: the owner's only choice is what the letter says. Its format is the validator's (src/engine/formatLimits.test.ts).",
  "listC:2":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:6":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:14":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:16":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:17":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:18":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:19":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:20":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:21":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:23":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:24":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:25":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:26":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:27":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:28":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:29":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:30":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:31":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:32":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
  "listC:33":
    "On List C, so plant whatever List A says (CAA 2001 s23(2)): an owner types it on the Equipment card like the walked List C items (laptop, machine, shop-counter, office-furniture) and it takes the same box, the AIA.",
};
