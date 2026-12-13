import { zValidator } from "@hono/zod-validator";
import type { ZodType } from "zod";

/**
 * JSON body validator that returns the shared API error shape.
 */
export const jsonBody = <T extends ZodType>(schema: T) =>
  zValidator("json", schema, (result) => {
    if (!result.success) {
      return Response.json(
        {
          error: "Invalid request body.",
          code: "bad_request",
          details: {
            issues: result.error.issues.map((issue) => ({
              path: issue.path.map(String),
              message: issue.message,
            })),
          },
        },
        { status: 400 },
      );
    }

    return undefined;
  });
