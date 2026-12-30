import Sandbox from "./sandbox";
export default function Page() {
  const installer = process.env.CULINA_INSTALLER_ORIGIN;
  if (installer && (!installer.startsWith("https://") || new URL(installer).origin !== installer))
    throw Error("Use a canonical HTTPS origin for the installer");
  return <Sandbox connected={process.env.CULINA_DEMO_CONNECTED === "1"} installer={installer} />;
}
