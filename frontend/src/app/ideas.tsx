import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { DietPreference, Food, IdeaDiet, MealType } from "@/api/types";
import { useAuth } from "@/auth/AuthContext";
import { tap } from "@/components/Button";
import { ZoomableImage } from "@/components/PhotoViewer";
import { Screen } from "@/components/Screen";
import { ScorePill } from "@/components/Score";
import { T } from "@/components/T";
import {
  Card,
  Empty,
  ErrorState,
  Loading,
  Segmented,
  ToggleRow,
} from "@/components/ui";
import { useFoodIdeas } from "@/hooks/queries";
import { mealTypeForNow } from "@/lib/dates";
import { draftStore } from "@/lib/draft";
import { MEAL_TYPES, mealLabel } from "@/lib/meals";
import { foodToItem } from "@/lib/nutrition";
import { fmt } from "@/lib/units";
import { radius, useTheme } from "@/theme";

const DIETS: { value: IdeaDiet | "all"; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "veg", label: "Vegetarian" },
  { value: "egg", label: "Veg + eggs" },
  { value: "vegan", label: "Vegan" },
];

/** The diet filter starts from what the user said in their profile. */
const DIET_FROM_PROFILE: Record<DietPreference, IdeaDiet | "all"> = {
  no_preference: "all",
  non_vegetarian: "all",
  vegetarian: "veg",
  eggetarian: "egg",
  vegan: "vegan",
};

const MEALS = MEAL_TYPES.map((m) => m.value);

/** "What to eat?": healthy everyday dishes for a meal, each rated four stars or more. */
export default function Ideas() {
  const { c } = useTheme();
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ meal?: string }>();
  const [mealType, setMealType] = useState<MealType>(
    MEALS.includes(params.meal as MealType)
      ? (params.meal as MealType)
      : mealTypeForNow(),
  );
  const [easy, setEasy] = useState(false);
  const [diet, setDiet] = useState<IdeaDiet | "all">(
    DIET_FROM_PROFILE[profile?.dietPreference ?? "no_preference"],
  );
  const ideas = useFoodIdeas(mealType, easy, diet === "all" ? undefined : diet);

  /** Starts a meal with this dish; the user can change the amount or add more before saving. */
  function add(food: Food) {
    tap();
    draftStore.start({
      mealType,
      inputMethod: "manual",
      items: [foodToItem(food)],
    });
    router.push("/log/review");
  }

  return (
    <Screen nav="back" title="What to eat?">
      <T color="textMuted">
        Healthy everyday dishes, each rated Good or Excellent. Tap one to add
        it to your day.
      </T>

      <Segmented
        options={MEAL_TYPES.map((m) => ({ value: m.value, label: m.label }))}
        value={mealType}
        onChange={setMealType}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipScroll}
        contentContainerStyle={styles.chips}
      >
        {DIETS.map((d) => {
          const active = d.value === diet;
          return (
            <Pressable
              key={d.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                tap();
                setDiet(d.value);
              }}
              style={[
                styles.chip,
                { backgroundColor: active ? c.text : c.surface },
              ]}
            >
              <T v="label" color={active ? "bg" : "textMuted"}>
                {d.label}
              </T>
            </Pressable>
          );
        })}
      </ScrollView>

      <Card style={{ paddingVertical: 4 }}>
        <ToggleRow
          title="Easy to cook only"
          hint="Quick, simple dishes"
          value={easy}
          onChange={setEasy}
          last
        />
      </Card>

      {ideas.isPending ? (
        <Loading shape="cards" />
      ) : ideas.isError ? (
        <ErrorState error={ideas.error} onRetry={() => ideas.refetch()} />
      ) : ideas.data.length === 0 ? (
        <Card>
          <Empty
            icon="restaurant-outline"
            title="Nothing matches these filters"
            hint="Try another meal, or switch off a filter."
          />
        </Card>
      ) : (
        <>
          <T v="label" color="textMuted">
            {ideas.data.length} {ideas.data.length === 1 ? "idea" : "ideas"} for{" "}
            {mealLabel(mealType).toLowerCase()}
          </T>
          <Card padded={false}>
            {ideas.data.map((food, i) => (
              <View
                key={food.id}
                style={[
                  styles.row,
                  i > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: c.border,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${food.name} to ${mealLabel(mealType)}`}
                  onPress={() => add(food)}
                  style={({ pressed }) => [
                    styles.main,
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  {food.imageUrl ? (
                    <ZoomableImage
                      uri={food.imageUrl}
                      style={[styles.photo, { backgroundColor: c.surfaceAlt }]}
                      label={food.name}
                    />
                  ) : (
                    <View
                      style={[
                        styles.photo,
                        styles.noPhoto,
                        { backgroundColor: c.brandSoft },
                      ]}
                    >
                      <Ionicons
                        name={
                          MEAL_TYPES.find((m) => m.value === mealType)!.icon
                        }
                        size={24}
                        color={c.brand}
                      />
                    </View>
                  )}
                  <View style={{ flex: 1, gap: 3 }}>
                    <T v="strong" numberOfLines={2}>
                      {food.name}
                    </T>
                    <T v="caption" color="textMuted" num>
                      {fmt(food.caloriesKcal)} kcal · {fmt(food.proteinG)} g
                      protein · {food.servingQty} {food.servingUnit}
                    </T>
                    <View style={styles.meta}>
                      {food.rating && (
                        <ScorePill rating={food.rating} small />
                      )}
                      {food.isEasy && (
                        <View
                          style={[
                            styles.tag,
                            { backgroundColor: c.surfaceAlt },
                          ]}
                        >
                          <Ionicons
                            name="flash"
                            size={11}
                            color={c.textMuted}
                          />
                          <T v="caption" color="textMuted">
                            {food.prepMinutes
                              ? `${food.prepMinutes} min`
                              : "No cooking"}
                          </T>
                        </View>
                      )}
                    </View>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`See why ${food.name} is rated this way`}
                  hitSlop={10}
                  onPress={() =>
                    router.push({
                      pathname: "/ratings/[id]",
                      params: { id: food.id },
                    })
                  }
                >
                  <Ionicons
                    name="information-circle-outline"
                    size={22}
                    color={c.textFaint}
                  />
                </Pressable>
              </View>
            ))}
          </Card>
          <T v="caption" color="textFaint" center>
            Nutrition values are estimates for a typical home-style serving.
          </T>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  // Lets the chip row scroll edge to edge past the screen padding.
  chipScroll: { marginHorizontal: -20, flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 20 },
  chip: {
    paddingHorizontal: 16,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  photo: { width: 68, height: 68, borderRadius: radius.md },
  noPhoto: { alignItems: "center", justifyContent: "center" },
  meta: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 1 },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    height: 20,
    borderRadius: 10,
  },
});
