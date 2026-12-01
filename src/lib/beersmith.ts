/** BeerSmith .bsmx export utilities. */
import {
  defaultEquipment,
  type Recipe,
  type RecipeFermentable,
  type RecipeHop,
  type RecipeYeast,
  type RecipeMisc,
  type MashStep,
  type HopUse,
  type Equipment,
} from "./recipe-calc";
import { allStyles } from "./store";

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&")
    .replace(/</g, "<")
    .replace(/>/g, ">")
    .replace(/"/g, "\"")
    .replace(/'/g, "&apos;")
}

function mapHopUseToBeerSmith(use: HopUse): string {
  switch (use) {
    case "dryhop":
      return "Dry Hop";
    case "whirlpool":
      return "Aroma";
    case "primeiro_mosto":
      return "First Wort";
    case "fervura":
    default:
      return "Boil";
  }
}

function mapFermentableTypeToBeerSmith(type: string): string {
  const t = (type || "").toLowerCase().trim();
  if (t === "adjunto" || t === "adjunct") return "Adjunct";
  if (t === "extrato" || t === "extract") return "Extract";
  if (t === "acucar" || t === "sugar") return "Sugar";
  return "Grain";
}

function mapMiscUseToBeerSmith(use: string): string {
  const u = (use || "").toLowerCase().trim();
  if (u === "mostura" || u === "mash") return "Mash";
  if (u.includes("prim") || u === "primary") return "Primary";
  if (u.includes("sec") || u === "secondary") return "Secondary";
  if (u.includes("envase") || u.includes("bottl") || u.includes("keg")) return "Bottling";
  return "Boil";
}

function getBeerSmithEquipmentType(eq: Equipment): string {
  return "Custom";
}

export function recipeToBeerSmithXml(recipe: Recipe): string {
  const lines: string[] = [];
  const boilHours = recipe.equipment.boilMinutes > 0 ? recipe.equipment.boilMinutes / 60 : 1;
  const boilVol = Number(
    (
      recipe.equipment.batchL +
      recipe.equipment.trubLossL +
      recipe.equipment.evaporationLh * boilHours
    ).toFixed(2)
  );
  const evapRatePct = boilVol > 0 ? Number(((recipe.equipment.evaporationLh / boilVol) * 100).toFixed(2)) : 0;

  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push("<Recipe>");
  lines.push(`  <Name>${escapeXml(recipe.name)}</Name>`);
  lines.push(`  <Version>${recipe.version || "1"}</Version>`);
  lines.push(`  <Brewer>${escapeXml(recipe.author || "")}</Brewer>`);
  lines.push(`  <BatchSize>${recipe.equipment.batchL}</BatchSize>`);
  lines.push(`  <BoilSize>${boilVol.toFixed(2)}</BoilSize>`);
  lines.push(`  <BoilTime>${recipe.equipment.boilMinutes}</BoilTime>`);
  lines.push(`  <Efficiency>${recipe.equipment.efficiency}</Efficiency>`);
  lines.push(`  <EvapRate>${evapRatePct}</EvapRate>`);
  lines.push(`  <TrubChillerLoss>${recipe.equipment.trubLossL}</TrubChillerLoss>`);
  lines.push(`  <FermenterLoss>${recipe.equipment.fermenterLossL}</FermenterLoss>`);
  if (recipe.notes) {
    lines.push(`  <Notes>${escapeXml(recipe.notes)}</Notes>`);
  }

  lines.push("  <Type>All Grain</Type>");
  lines.push("  <BS_VERSION>3</BS_VERSION>");
  lines.push("  <USER_ADJUSTED>false</USER_ADJUSTED>");

  // Equipment profile with BeerSmith-specific fields
  lines.push("  <Equipment>");
  lines.push(`    <Name>Equipamento BrewCraft</Name>`);
  lines.push(`    <Version>1</Version>`);
  lines.push(`    <BatchSize>${recipe.equipment.batchL}</BatchSize>`);
  lines.push(`    <BoilSize>${boilVol.toFixed(2)}</BoilSize>`);
  lines.push(`    <BoilTime>${recipe.equipment.boilMinutes}</BoilTime>`);
  lines.push(`    <EvapRate>${evapRatePct}</EvapRate>`);
  lines.push(`    <TrubChillerLoss>${recipe.equipment.trubLossL}</TrubChillerLoss>`);
  lines.push(`    <FermenterLoss>${recipe.equipment.fermenterLossL}</FermenterLoss>`);
  lines.push(`    <Efficiency>${recipe.equipment.efficiency}</Efficiency>`);
  lines.push(`    <BS_VERSION>3</BS_VERSION>`);
  lines.push(`    <TYPE>${getBeerSmithEquipmentType(recipe.equipment)}</TYPE>`);
  lines.push("  </Equipment>");

  // Style reference (BJCP)
  if (recipe.styleCode) {
    const style = allStyles().find(
      (s) => s.code.toLowerCase() === recipe.styleCode.toLowerCase()
    );
    lines.push("  <Style>");
    lines.push(`    <Name>${escapeXml(style?.name || recipe.styleCode)}</Name>`);
    lines.push(`    <Version>1</Version>`);
    const catNum = recipe.styleCode.replace(/[A-Za-z]/g, "");
    const letter = recipe.styleCode.replace(/[0-9]/g, "");
    if (catNum) lines.push(`    <CategoryNumber>${catNum}</CategoryNumber>`);
    if (letter) lines.push(`    <StyleLetter>${letter}</StyleLetter>`);
    lines.push("    <StyleGuide>BJCP 2021</StyleGuide>");
    lines.push("    <Type>Ale</Type>");
    lines.push("  </Style>");
  }

  // Fermentables
  lines.push("  <Fermentables>");
  for (const f of recipe.fermentables) {
    const yieldPct = (((f.potential - 1) * 1000) / 0.46214).toFixed(2);
    lines.push("    <Fermentable>");
    lines.push(`      <Name>${escapeXml(f.name)}</Name>`);
    lines.push("      <Version>1</Version>");
    lines.push(`      <Amount>${f.kg}</Amount>`);
    lines.push(`      <Type>${mapFermentableTypeToBeerSmith(f.type)}</Type>`);
    lines.push(`      <Yield>${yieldPct}</Yield>`);
    lines.push(`      <Potential>${f.potential}</Potential>`);
    lines.push(`      <Color>${f.color}</Color>`);
    if (f.price) lines.push(`      <Price>${f.price}</Price>`);
    lines.push("    </Fermentable>");
  }
  lines.push("  </Fermentables>");

  // Hops
  lines.push("  <Hops>");
  for (const h of recipe.hops) {
    const xmlTime = h.use === "dryhop" ? (h.dryHopDay ?? 3) * 1440 : h.minutes;
    lines.push("    <Hop>");
    lines.push(`      <Name>${escapeXml(h.name)}</Name>`);
    lines.push("      <Version>1</Version>");
    lines.push(`      <Amount>${(h.grams / 1000).toFixed(4)}</Amount>`);
    lines.push(`      <Alpha>${h.alpha}</Alpha>`);
    lines.push(`      <Use>${mapHopUseToBeerSmith(h.use)}</Use>`);
    lines.push(`      <Time>${xmlTime}</Time>`);
    if (h.use === "dryhop" && h.dryHopDay !== undefined) {
      lines.push(`      <DryHopDay>${h.dryHopDay}</DryHopDay>`);
    }
    if (h.price) lines.push(`      <Price>${h.price}</Price>`);
    lines.push("    </Hop>");
  }
  lines.push("  </Hops>");

  // Yeasts
  lines.push("  <Yeasts>");
  for (const y of recipe.yeasts) {
    lines.push("    <Yeast>");
    lines.push(`      <Name>${escapeXml(y.name)}</Name>`);
    lines.push("      <Version>1</Version>");
    lines.push("      <Type>Ale</Type>");
    lines.push("      <Form>Dry</Form>");
    lines.push(`      <Amount>${y.packs}</Amount>`);
    lines.push(`      <Attenuation>${y.attenuation}</Attenuation>`);
    if (y.price) lines.push(`      <Price>${y.price}</Price>`);
    lines.push("    </Yeast>");
  }
  lines.push("  </Yeasts>");

  // Miscs
  if (recipe.miscs.length > 0) {
    lines.push("  <Miscs>");
    for (const m of recipe.miscs) {
      const isWeight = m.unit === "kg" || m.unit === "g";
      const xmlAmount = m.unit === "g" ? m.amount / 1000 : m.amount;
      lines.push("    <Misc>");
      lines.push(`      <Name>${escapeXml(m.name)}</Name>`);
      lines.push("      <Version>1</Version>");
      lines.push("      <Type>Other</Type>");
      lines.push(`      <Use>${escapeXml(mapMiscUseToBeerSmith(m.use))}</Use>`);
      lines.push(`      <Amount>${xmlAmount}</Amount>`);
      lines.push(`      <AmountIsWeight>${isWeight ? "TRUE" : "FALSE"}</AmountIsWeight>`);
      lines.push(`      <Unit>${escapeXml(m.unit)}</Unit>`);
      if (m.price) lines.push(`      <Price>${m.price}</Price>`);
      lines.push("    </Misc>");
    }
    lines.push("  </Miscs>");
  }

  // Mash profile with steps
  if (recipe.mashSteps.length > 0) {
    lines.push("  <Mash>");
    lines.push("    <Name>Perfil de Mostura</Name>");
    lines.push("    <Version>1</Version>");
    lines.push("    <GrainTemp>20</GrainTemp>");
    lines.push("    <MashSteps>");
    for (const s of recipe.mashSteps) {
      lines.push("      <MashStep>");
      lines.push(`        <Name>${escapeXml(s.name)}</Name>`);
      lines.push("        <Version>1</Version>");
      lines.push("        <Type>Temperature</Type>");
      lines.push(`        <StepTemp>${s.tempC}</StepTemp>`);
      lines.push(`        <StepTime>${s.minutes}</StepTime>`);
      lines.push("      </MashStep>");
    }
    lines.push("    </MashSteps>");
    lines.push("  </Mash>");
  }

  // Fermentation
  lines.push(`  <PrimaryTemp>${recipe.fermentationTempC}</PrimaryTemp>`);
  lines.push(`  <PrimaryAge>${recipe.fermentationDays}</PrimaryAge>`);

  // Tasting notes placeholder
  lines.push("  <TastingNotes></TastingNotes>");
  lines.push("  <TastingDate></TastingDate>");

  lines.push("</Recipe>");
  return lines.join("\n");
}
