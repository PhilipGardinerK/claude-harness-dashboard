"use client";

import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Could not load this page</CardTitle>
        <CardDescription>{error.message || "Something went wrong reading the harness."}</CardDescription>
      </CardHeader>
      <div className="px-4 pb-4">
        <Button onClick={reset}>Try again</Button>
      </div>
    </Card>
  );
}
