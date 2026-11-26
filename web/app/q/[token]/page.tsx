import { Questionnaire } from "./Questionnaire";

// The vendor's questionnaire link, sent by the agent by text or email.
// Params are runtime data under cacheComponents; loading.tsx is the fallback.
export default async function Page({ params }: PageProps<"/q/[token]">) {
  const { token } = await params;
  return <Questionnaire token={token} />;
}

export const metadata = { title: "Your property questionnaire · Know My Home", robots: { index: false } };
