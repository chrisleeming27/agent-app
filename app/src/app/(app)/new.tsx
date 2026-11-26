import { router } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";

import { Chips } from "@/components/Chips";
import { Screen, TopBar } from "@/components/Screen";
import { Body, Button, Field } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { PROPERTY_TYPES } from "@/lib/listings";
import { toNzE164 } from "@/lib/phone";
import { supabase } from "@/lib/supabase";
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

  async function save() {
    if (!address.trim() || !city.trim()) {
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
        address_line: address.trim(),
        suburb: suburb.trim() || null,
        city: city.trim(),
        property_type: type,
        vendor_name: vendorName.trim() || null,
        vendor_phone: phone,
      })
      .select("id")
      .single();
    setBusy(false);
    if (e || !data) {
      setError("We couldn't save the listing. Check your connection and try again.");
      return;
    }
    router.replace({ pathname: "/listing/[id]", params: { id: data.id } });
  }

  return (
    <View style={{ flex: 1 }}>
      <TopBar title="New listing" onBack={() => router.back()} />
      <Screen bottom={<View style={{ flex: 1 }}><Button label="Save listing" onPress={save} busy={busy} /></View>}>
        <Field label="Street address" value={address} onChangeText={setAddress} placeholder="14 Totara Grove" autoCapitalize="words" textContentType="streetAddressLine1" />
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
