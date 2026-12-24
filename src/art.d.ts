declare module "virtual:roster-art" {
  const art: Record<
    string,
    {
      icon: string;
      shiny?: string;
      forms?: Record<string, { icon?: string; shiny?: string; illustration?: string }>;
      female?: string;
      portrait?: string;
      illustration?: string;
      width: number;
      height: number;
    }
  >;
  export default art;
}
