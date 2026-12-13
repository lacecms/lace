import * as v from "valibot";
import { identifierSchema } from "../shared/primitives.js";

const deliverySchema = v.strictObject({
  version: v.literal(1),
  type: v.literal("trash-group"),
  groupId: identifierSchema,
});

export type TrashGroupDelivery = v.InferOutput<typeof deliverySchema>;

export function parseTrashGroupDelivery(body: unknown): TrashGroupDelivery | null {
  const parsed = v.safeParse(deliverySchema, body);
  return parsed.success ? parsed.output : null;
}
