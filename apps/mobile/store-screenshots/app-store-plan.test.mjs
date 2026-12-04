/* global describe, expect, it */
import { describeStep, planAppStoreUpload } from "./app-store-plan.mjs"

const nine = (target, locale) =>
  ["01", "02", "03", "04", "05", "06", "07", "08", "08b"].map((id) => `${target}/${locale}/${id}.png`)

const localization = (id, locale, sets = []) => ({ id, locale, sets })

describe("planAppStoreUpload", () => {
  it("replaces the 6.9-inch iPhone and 13-inch iPad sets and deletes the 6.5-inch set", () => {
    const { steps, mapped } = planAppStoreUpload({
      locales: ["en"],
      localizations: [
        localization("loc-en", "en-US", [
          { id: "set-67", displayType: "APP_IPHONE_67", count: 9 },
          { id: "set-65", displayType: "APP_IPHONE_65", count: 3 },
          { id: "set-ipad", displayType: "APP_IPAD_PRO_3GEN_129", count: 9 },
        ]),
      ],
      imagesOf: nine,
    })

    expect(mapped).toEqual(["en-US"])
    expect(steps.map((step) => [step.kind, step.displayType, step.setId])).toEqual([
      ["replace", "APP_IPHONE_67", "set-67"],
      ["replace", "APP_IPAD_PRO_3GEN_129", "set-ipad"],
      ["delete-set", "APP_IPHONE_65", "set-65"],
    ])
    expect(steps[0].files).toHaveLength(9)
    expect(describeStep(steps[2])).toContain("delete the set and its 3 screenshots")
  })

  it("deletes nothing in a localization without a 6.5-inch set, and creates the missing sets", () => {
    const { steps } = planAppStoreUpload({
      locales: ["pt-PT"],
      localizations: [localization("loc-pt", "pt-PT")],
      imagesOf: nine,
    })

    expect(steps.map((step) => [step.kind, step.displayType, step.setId])).toEqual([
      ["replace", "APP_IPHONE_67", null],
      ["replace", "APP_IPAD_PRO_3GEN_129", null],
    ])
  })

  it("leaves the 6.5-inch set of a localization it does not upload alone", () => {
    const { steps, mapped } = planAppStoreUpload({
      locales: ["es"],
      localizations: [
        localization("loc-en", "en-US", [{ id: "set-65", displayType: "APP_IPHONE_65", count: 3 }]),
        localization("loc-es", "es-ES"),
      ],
      imagesOf: nine,
    })

    expect(mapped).toEqual(["es-ES"])
    expect(steps.every((step) => step.ascLocale === "es-ES")).toBe(true)
    expect(steps.some((step) => step.kind === "delete-set")).toBe(false)
  })

  it("refuses a set the App Store would reject before planning any change", () => {
    expect(() =>
      planAppStoreUpload({
        locales: ["en"],
        localizations: [localization("loc-en", "en-US", [{ id: "set-65", displayType: "APP_IPHONE_65", count: 3 }])],
        imagesOf: (target, locale) => (target === "app-store-ipad-13" ? [] : nine(target, locale)),
      }),
    ).toThrow("app-store-ipad-13/en has 0 images")
  })
})
