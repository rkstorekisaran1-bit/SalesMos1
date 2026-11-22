import { supabase, isCloudConfigured } from "./supabase.js";
const KEY = "csa_customers_v1";
export async function getCustomers() {
  if (isCloudConfigured) {
    const { data, error } = await supabase.from("customers").select("*, vehicles(*), payments(*)").order("created_at", {ascending:false});
    if (error) throw error;
    return data || [];
  }
  return JSON.parse(localStorage.getItem(KEY) || "[]");
}
export async function saveCustomer(record) {
  if (isCloudConfigured) {
    const { data, error } = await supabase.from("customers").insert({
      full_name: record.full_name, nik: record.nik, birth_place: record.birth_place,
      birth_date: record.birth_date || null, occupation: record.occupation, address: record.address,
      phone: record.phone, email: record.email, sales_name: record.sales_name
    }).select().single();
    if (error) throw error;
    if (record.vehicle) {
      const {error: ve} = await supabase.from("vehicles").insert({...record.vehicle, customer_id:data.id});
      if (ve) throw ve;
    }
    if (record.payment) {
      const {error: pe} = await supabase.from("payments").insert({...record.payment, customer_id:data.id});
      if (pe) throw pe;
    }
    return data;
  }
  const all = JSON.parse(localStorage.getItem(KEY) || "[]");
  const item = {...record, id: crypto.randomUUID(), created_at: new Date().toISOString()};
  localStorage.setItem(KEY, JSON.stringify([item, ...all]));
  return item;
}
export async function deleteCustomer(id) {
  if (isCloudConfigured) {
    const {error} = await supabase.from("customers").delete().eq("id", id);
    if (error) throw error;
  } else {
    const all = JSON.parse(localStorage.getItem(KEY) || "[]").filter(x => x.id !== id);
    localStorage.setItem(KEY, JSON.stringify(all));
  }
}
