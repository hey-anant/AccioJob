import { useQuery } from '@tanstack/react-query';

export default function App() {
  const { data } = useQuery({
    queryKey: ['health'],
    queryFn: async () => {
      const res = await fetch('/api/health');
      return res.json() as Promise<{ status: string }>;
    },
  });

  return (
    <main className="min-h-screen bg-[#0B1020] text-[#F4F1E8] flex items-center justify-center p-6">
      <div className="bg-[#141B30] rounded-xl p-6 max-w-md w-full border border-white/10">
        <h1 className="text-2xl font-bold tracking-tight">Krikbuzz Live</h1>
        <p className="text-[#9AA3BD] mt-2 text-sm">
          Floodlight Match Centre — API Status: {data?.status ?? 'checking...'}
        </p>
      </div>
    </main>
  );
}
