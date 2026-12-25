import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, TextInput, type TextStyle, View } from 'react-native';
import type { Food, ProductCategory } from '@/api/types';
import { Button, tap } from '@/components/Button';
import { FoodRow } from '@/components/FoodRow';
import { RatingGuide } from '@/components/RatingGuide';
import { PageTitle, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Empty, ErrorState, Loading } from '@/components/ui';
import { useFoodCategories, useFoodRatings } from '@/hooks/queries';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { CATEGORIES } from '@/lib/ratingView';
import { fmt } from '@/lib/units';
import { type ColorName, font, radius, useTheme } from '@/theme';

type Order = 'best' | 'worst';
type Kind = 'all' | 'packaged' | 'basic';
/** A tile in the category row: everything, one shelf of packaged products, or everyday home foods. */
type TileKey = 'all' | 'basic' | ProductCategory;

const KINDS: { value: Kind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'packaged', label: 'Packaged' },
  { value: 'basic', label: 'Home foods' },
];

const ALL_SHELVES = Object.keys(CATEGORIES) as ProductCategory[];

/** Foods and packaged products scored out of 5 for how healthy they are: search, scan or browse like a shop's catalogue. */
/** What this tab shows, so that it is brought up to date when it is come back to. */
const RATINGS_SHOW = ['foods'];

export default function Ratings() {
  const { c } = useTheme();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState<Order>('best');
  const [kind, setKind] = useState<Kind>('all');
  const [category, setCategory] = useState<ProductCategory | null>(null);
  const [guide, setGuide] = useState(false);

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const shelves = useFoodCategories();
  useRefreshOnFocus(RATINGS_SHOW);
  // Shelves in the server's order once known; the full set until then, so the row does not jump.
  const shelfKeys = useMemo(() => (shelves.data?.length ? shelves.data.map(s => s.category) : ALL_SHELVES), [shelves.data]);
  const tiles = useMemo<TileInfo[]>(() => {
    const photos = new Map(shelves.data?.map(s => [s.category, s.images ?? []]));
    return [
      { value: 'all' as const, label: 'All', emoji: '🛍️', tint: 'brandSoft' as const, images: [] },
      ...shelfKeys.map(key => ({ value: key, label: CATEGORIES[key].label, emoji: CATEGORIES[key].emoji, tint: CATEGORIES[key].tint, images: photos.get(key) ?? [] })),
      { value: 'basic' as const, label: 'Home foods', emoji: '🍛', tint: 'brandSoft' as const, images: [] },
    ];
  }, [shelfKeys, shelves.data]);

  // The grid starts short and grows a page at a time on "Show more"; a new search or filter
  // starts it short again. A shelf holds packaged products only.
  const ratings = useFoodRatings(query, order, category ? 'packaged' : kind, category ?? undefined);
  // While the answer to a new search or filter is on its way the previous one stays on screen.
  const switching = ratings.isPlaceholderData;

  const pick = useCallback((key: TileKey) => {
    tap();
    if (key === 'all' || key === 'basic') {
      setCategory(null);
      setKind(key);
    } else {
      setCategory(key);
      setKind('packaged');
    }
  }, []);
  const picked: TileKey | null = category ?? (kind === 'basic' ? 'basic' : kind === 'all' ? 'all' : null);

  const foods = ratings.data?.foods;
  // The products the team collected itself come first from the server; they get a heading of their own.
  const sections = useMemo(() => {
    const fresh = (foods ?? []).filter(f => f.isFeatured);
    const rest = (foods ?? []).filter(f => !f.isFeatured);
    const both = fresh.length > 0 && rest.length > 0;
    return [
      { key: 'fresh', title: both ? 'New on the shelves' : null, foods: fresh },
      { key: 'rest', title: both ? 'More foods' : null, foods: rest },
    ].filter(section => section.foods.length > 0);
  }, [foods]);

  const scope = category ? CATEGORIES[category].label : kind === 'basic' ? 'Home foods' : kind === 'packaged' ? 'Packaged' : null;
  const countLine = (total: number) => {
    const n = fmt(total);
    if (query) return `${n} ${total === 1 ? 'result' : 'results'} for "${query}"${scope ? ` in ${scope}` : ''}`;
    if (total === 1) return '1 food';
    if (category) return `${n} ${CATEGORIES[category].label.toLowerCase()}`;
    return `${n} ${kind === 'basic' ? 'home foods' : kind === 'packaged' ? 'packaged products' : 'foods'}`;
  };

  const sortButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={order === 'best' ? 'Healthiest first. Tap for least healthy first' : 'Least healthy first. Tap for healthiest first'}
      hitSlop={8}
      onPress={() => {
        tap();
        setOrder(order === 'best' ? 'worst' : 'best');
      }}
      style={({ pressed }) => [styles.sort, pressed && styles.pressed]}
    >
      <Ionicons name="swap-vertical" size={15} color={c.brand} />
      <T v="label" color="brand">
        {order === 'best' ? 'Healthiest first' : 'Least healthy first'}
      </T>
    </Pressable>
  );

  return (
    <Screen edges={['left', 'right']}>
      <PageTitle
        title="Food ratings"
        right={
          <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setGuide(true)} style={styles.help}>
            <Ionicons name="help-circle-outline" size={18} color={c.brand} />
            <T v="label" color="brand">
              How it works
            </T>
          </Pressable>
        }
      />

      <View style={styles.searchRow}>
        <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Ionicons name="search" size={19} color={c.textMuted} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Search biscuits, noodles, dal…"
            placeholderTextColor={c.textFaint}
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search food ratings"
            style={[font, styles.searchInput, NO_OUTLINE, { color: c.text }]}
          />
          {text !== '' && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={10}
              onPress={() => {
                setText('');
                setQuery('');
              }}
            >
              <Ionicons name="close-circle" size={20} color={c.textFaint} />
            </Pressable>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scan a pack's barcode"
          onPress={() => {
            tap();
            router.push('/ratings/scan');
          }}
          style={({ pressed }) => [styles.scan, { backgroundColor: c.brand }, pressed && styles.pressed]}
        >
          <Ionicons name="barcode-outline" size={24} color={c.onBrand} />
        </Pressable>
      </View>

      {!query && (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/ratings/scan')}
          style={({ pressed }) => [styles.banner, { backgroundColor: c.brandSoft }, pressed && styles.pressed]}
        >
          <T style={styles.bannerEmoji}>🛒</T>
          <T v="small" style={{ flex: 1 }} numberOfLines={2}>
            <T v="label">Healthy, or just hyped? </T>
            Scan a pack to see its score.
          </T>
          <Ionicons name="chevron-forward" size={16} color={c.brand} />
        </Pressable>
      )}

      {/* The shelves in one row that slides sideways, each tile showing packs from the shelf. */}
      <T v="label" color="textMuted" style={styles.sectionTitle}>
        Browse by shelf
      </T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.tiles}>
        {tiles.map(tile => (
          <Tile key={tile.value} {...tile} selected={picked === tile.value} onPick={pick} />
        ))}
      </ScrollView>

      {/* One choice of three, always all in view: no row to slide. */}
      <View style={[styles.segments, { backgroundColor: c.surfaceAlt }]}>
        {KINDS.map(k => {
          const active = k.value === (category ? 'packaged' : kind);
          return (
            <Pressable
              key={k.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                tap();
                setKind(k.value);
                // A shelf is packaged products only, so the other two step off the shelf.
                if (k.value !== 'packaged') setCategory(null);
              }}
              style={[styles.segment, active && { backgroundColor: c.surface }]}
            >
              <T v="label" color={active ? 'text' : 'textMuted'}>
                {k.label}
              </T>
            </Pressable>
          );
        })}
      </View>

      {ratings.isPending ? (
        <Loading shape="list" />
      ) : ratings.isError ? (
        <ErrorState error={ratings.error} onRetry={() => ratings.refetch()} />
      ) : switching ? (
        <>
          <View style={styles.count}>
            <ActivityIndicator size="small" color={c.brand} />
            <T v="label" color="textMuted">
              Updating…
            </T>
          </View>
          <List sections={sections} dim />
        </>
      ) : ratings.data.foods.length === 0 ? (
        <Empty
          icon="search-outline"
          title={query ? `Nothing found for "${query}"${scope ? ` in ${scope}` : ''}` : 'No rated foods here yet'}
          hint="Scan a pack's barcode to add a product."
          action={<Button title="Scan a pack" icon="barcode-outline" small onPress={() => router.push('/ratings/scan')} />}
        />
      ) : (
        <>
          <View style={styles.count}>
            <T v="label" color="textMuted" numberOfLines={1} style={{ flex: 1 }}>
              {countLine(ratings.data.total)}
            </T>
            {sortButton}
          </View>
          <List sections={sections} />
          {ratings.data.total > ratings.data.foods.length && (
            <>
              {ratings.hasNextPage && (
                <Button title="Show more" variant="secondary" small loading={ratings.isFetchingNextPage} onPress={() => ratings.fetchNextPage()} />
              )}
              <T v="caption" color="textFaint" center>
                Showing {ratings.data.foods.length} of {fmt(ratings.data.total)}. Search to find a specific food.
              </T>
            </>
          )}
        </>
      )}

      <RatingGuide visible={guide} onClose={() => setGuide(false)} />
    </Screen>
  );
}

/** The foods as rows on one card, under a heading when there is more than one group. */
const List = React.memo(function List({ sections, dim }: { sections: { key: string; title: string | null; foods: Food[] }[]; dim?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={[styles.sections, dim && styles.dim]}>
      {sections.map(section => (
        <View key={section.key} style={styles.section}>
          {section.title && (
            <T v="label" color="textMuted" style={styles.sectionTitle}>
              {section.title}
            </T>
          )}
          <View style={[styles.list, { backgroundColor: c.surface }]}>
            {section.foods.map((food, i) => (
              <FoodRow key={food.id} food={food} first={i === 0} />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
});

interface TileInfo {
  value: TileKey;
  label: string;
  emoji: string;
  tint: ColorName;
  /** Pack photos from the shelf; the emoji stands in when there are none. */
  images: string[];
}

/** One tile of the category grid: a rounded square with packs from the shelf, and its name under it. */
const Tile = React.memo(function Tile({
  value,
  label,
  emoji,
  tint,
  images,
  selected,
  onPick,
}: TileInfo & { selected: boolean; onPick: (value: TileKey) => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={() => onPick(value)}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      {/* Packs are photographed on white, so the square is white in both themes. */}
      <View style={[styles.tileBox, { backgroundColor: images.length ? '#FFFFFF' : c[tint], borderColor: selected ? c.brand : c.border }, selected && styles.tileBoxOn]}>
        {images.length === 0 ? (
          <T style={styles.tileEmoji}>{emoji}</T>
        ) : (
          images.slice(0, 2).map((uri, i) => (
            <Image key={uri} source={{ uri }} resizeMode="contain" style={images.length > 1 ? (i === 0 ? styles.packBack : styles.packFront) : styles.packOnly} />
          ))
        )}
      </View>
      <T v="caption" center numberOfLines={2} color={selected ? 'brand' : 'text'} style={selected && styles.tileLabelOn}>
        {label}
      </T>
    </Pressable>
  );
});

// The search bar's own border shows where you are typing, so the browser's outline is switched off on web.
const NO_OUTLINE = { outlineStyle: 'none' } as unknown as TextStyle;

const GUTTER = 20;

const styles = StyleSheet.create({
  help: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pressed: { opacity: 0.7 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  search: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 50,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 16, paddingVertical: 0, height: '100%' },
  scan: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.md },
  bannerEmoji: { fontSize: 22, lineHeight: 28 },
  // Lets a row scroll edge to edge past the screen padding.
  bleed: { marginHorizontal: -GUTTER, flexGrow: 0 },
  tiles: { gap: 10, paddingHorizontal: GUTTER },
  // Four and a bit fit across a phone, so the next one peeks in and shows the row slides.
  tile: { width: 72, alignItems: 'center', gap: 6 },
  tileBox: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  tileBoxOn: { borderWidth: 2 },
  // Two packs, one a little behind the other, like goods on a shelf.
  packBack: { position: 'absolute', left: '8%', top: '10%', width: '58%', height: '72%' },
  packFront: { position: 'absolute', right: '8%', bottom: '8%', width: '58%', height: '68%' },
  packOnly: { width: '78%', height: '78%' },
  tileEmoji: { fontSize: 26, lineHeight: 34 },
  tileLabelOn: { fontWeight: '700' },
  segments: { flexDirection: 'row', padding: 4, borderRadius: radius.pill },
  segment: { flex: 1, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 24 },
  sections: { gap: 18 },
  section: { gap: 8 },
  sectionTitle: { textTransform: 'uppercase', letterSpacing: 0.6 },
  list: { borderRadius: radius.md, overflow: 'hidden' },
  dim: { opacity: 0.5 },
});
