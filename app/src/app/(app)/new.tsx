import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Chips } from "@/components/Chips";
import { Screen, TopBar } from "@/components/Screen";
import { Body, Button, Field } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { PROPERTY_TYPES, fetchAndSaveLinz, searchLinzAddresses } from "@/lib/listings";
import { toNzE164 } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
import type { LinzAddress } from "@/shared/linz";
import { color, font, space } from "@/theme/tokens";

// Address is typed in for the pilot. LINZ address autocomplete (spec: MVP,
// "address resolves to a LINZ parcel and title") comes after.
export default function NewListing() {
  const { agent } = useAuth();
  const [address, setAddress] = useState("");
  const [suburb, setSuburb] = useState("");
  const [city, setCity] = useState("");
  const [type, setType] = useState<string | null>("house");
  const [vendorName, setVendorName] = useState("");
  const [vendorPhone, setVendorPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [match, setMatch] = useState<LinzAddress | null>(null);
  const [suggestions, setSuggestions] = useState<LinzAddress[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);

  // LINZ address autocomplete. Typing still works if LINZ doesn't answer.
  useEffect(() => {
    // LINZ matches from the start of the address, so search on the street part only:
    // "17 Perth Street, Newtown, Wellington" -> "17 Perth Street".
    const q = address.split(",")[0].trim();
    if (match || q.length < 3) {
      setSuggestions([]);
      setSearchFailed(false);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await searchLinzAddresses(q);
        if (live) {
          setSuggestions(r);
          setSearchFailed(false);
        }
      } catch {
        if (live) setSearchFailed(true);
      } finally {
        if (live) setSearching(false);
      }
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [address, match]);

  function pick(a: LinzAddress) {
    setMatch(a);
    setAddress(a.address_line);
    setSuburb(a.suburb ?? "");
    setCity(a.city ?? "");
    setSuggestions([]);
  }

  async function save() {
    // Someone may type the whole address in the first box: "17 Perth Street, Newtown, Wellington".
    const parts = address.split(",").map((x) => x.trim()).filter(Boolean);
    let street = address.trim();
    let sub = suburb.trim();
    let town = city.trim();
    if (!match && parts.length > 1) {
      street = parts[0];
      if (!town) town = parts[parts.length - 1];
      if (!sub && parts.length > 2) sub = parts[1];
    }
    if (!street || !town) {
      setError("Add the street address and city.");
      return;
    }
    const phone = vendorPhone.trim() ? toNzE164(vendorPhone) : null;
    if (vendorPhone.trim() && !phone) {
      setError("The vendor's mobile doesn't look like an NZ mobile number, like 021 123 4567.");
      return;
    }
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase
      .from("listings")
      .insert({
        agent_id: agent!.id,
        address_line: street,
        suburb: sub || null,
        city: town,
        property_type: type,
        vendor_name: vendorName.trim() || null,
        vendor_phone: phone,
        linz_address_id: match?.address_id ?? null,
        lat: match?.lat ?? null,
        lng: match?.lng ?? null,
      })
      .select("id")
      .single();
    if (data && match) {
      // Title and property facts; if LINZ is slow the review screen has a Retry.
      await fetchAndSaveLinz(data.id, match.address_id).catch(() => null);
    }
    setBusy(false);
    if (e || !data) {
      setError("We couldn't save the listing. Check your connection and try again.");
      return;
    }
    router.replace({ pathname: "/listing/[id]", params: { id: data.id } });
  }

  return (
    <View style={{ flex: 1 }}>
      <TopBar title="New listing" />
      <Screen bottom={<View style={{ flex: 1 }}><Button label="Save listing" onPress={save} busy={busy} /></View>}>
        <Field label="Street address" value={address} onChangeText={(t) => { setMatch(null); setAddress(t); }} placeholder="14 Totara Grove" autoCapitalize="words" textContentType="streetAddressLine1" hint={match ? undefined : "Start typing and pick the address from LINZ."} />
        {match ? (
          <Body style={{ marginTop: -space[3], marginBottom: space[4], color: color.light.link }}>Matched to LINZ: {match.full_address}</Body>
        ) : suggestions.length > 0 ? (
          <View accessibilityRole="list" style={{ borderTopWidth: 1, borderColor: color.light.line, marginBottom: space[4] }}>
            {suggestions.map((a) => (
              <Pressable key={a.address_id} accessibilityRole="button" accessibilityLabel={`Use ${a.full_address}`} onPress={() => pick(a)}
                style={{ paddingVertical: space[3], borderBottomWidth: 1, borderColor: color.light.line }}>
                <Text style={{ fontFamily: font.sansMedium, fontSize: 16, color: color.light.ink }}>{a.full_address}</Text>
              </Pressable>
            ))}
          </View>
        ) : searching ? (
          <Body style={{ marginTop: -space[3], marginBottom: space[4] }}>Searching LINZ…</Body>
        ) : searchFailed ? (
          <Body style={{ marginTop: -space[3], marginBottom: space[4] }}>LINZ didn't respond. Type the address in full and carry on, or try again.</Body>
        ) : address.trim().length >= 3 ? (
          <Body style={{ marginTop: -space[3], marginBottom: space[4] }}>Address not matched to LINZ. You can still save it as typed.</Body>
        ) : null}
        <Field label="Suburb" value={suburb} onChangeText={setSuburb} placeholder="Karori" autoCapitalize="words" />
        <Field label="City" value={city} onChangeText={setCity} placeholder="Wellington" autoCapitalize="words" textContentType="addressCity" />

        <Text style={{ fontFamily: font.sansSemiBold, fontSize: 16, color: color.light.ink, marginBottom: space[3] }}>
          Property type
        </Text>
        <View style={{ marginBottom: space[6] }}>
          <Chips options={PROPERTY_TYPES} value={type} onChange={setType} />
        </View>

        <Field label="Vendor's name" value={vendorName} onChangeText={setVendorName} placeholder="Sam Wilson" autoCapitalize="words" />
        <Field
          label="Vendor's mobile"
          value={vendorPhone}
          onChangeText={setVendorPhone}
          placeholder="021 123 4567"
          keyboardType="phone-pad"
          hint="Only you see this. It's never shown on the fact sheet."
        />
        {error ? <Body style={{ color: color.light.ink, fontFamily: font.sansMedium }}>{error}</Body> : null}
      </Screen>
    </View>
  );
}
