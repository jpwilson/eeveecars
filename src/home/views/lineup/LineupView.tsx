import {
  Box,
  Button,
  Flex,
  Grid,
  GridItem,
  Show,
  Hide,
  HStack,
  Tag,
  TagLabel,
  TagCloseButton,
  Wrap,
  WrapItem,
  useBreakpointValue,
  useDisclosure,
  useColorModeValue,
  Drawer,
  DrawerBody,
  DrawerHeader,
  DrawerOverlay,
  DrawerContent,
  DrawerCloseButton,
  Heading,
  Text,
  Badge,
  Image,
  Select,
} from "@chakra-ui/react";
import { FaThList, FaTh } from "react-icons/fa";
import CarGrid from "../../../components/CarGrid";
import CarTable from "../../../components/CarTable";
import ManufacturerList from "../../../components/ManufacturerList";
import SearchInput from "../../../components/SearchInput";
import { useEffect, useRef, useState } from "react";
import { CatalogMakeSummary } from "../../../types/catalog";
import useHomeCars, { HOME_MARKETS } from "../../../hooks/useHomeCars";
import MakeLogo from "../../../components/catalog/MakeLogo";
import FeatureSelector, { formatBucketLabel } from "../../../components/FeatureSelector";
import SortSelector from "../../../components/SortSelector";
import { SortOption } from "../../../types/types";
import { Car, SelectedFeature } from "../../../hooks/useCars";
import { useCompare } from "../../../contexts/CompareContext";
import CompareBar from "../../../components/CompareBar";
import ComparisonModal from "../../../components/ComparisonModal";
import NewsTicker from "../../../components/NewsTicker";
import FeaturedRow from "../../../components/FeaturedRow";
import { track } from "../../../utils/analytics";
import { HomeCardLink, useHomeSearchTracking, useHomeTrack, useHomeViewReady } from "../../kit";

/**
 * The Lineup home view: today's home page (grid / table, filters, market picker, brand
 * sidebar, compare). Moved from src/pages/HomePage.tsx unchanged in behaviour; the search
 * box moved from the NavBar into its own toolbar, and its links and events carry
 * `view: "lineup"` (home_card_clicked, filter_used, home_search_used, home_compare_used).
 */
function LineupView() {
  const [selectedMake, setSelectedMake] = useState<CatalogMakeSummary | null>(null);
  // Headline market for prices / ranges (US by default; "" = all markets)
  const [market, setMarket] = useState("US");
  const [selectedFeatures, setSelectedFeatures] = useState<SelectedFeature[]>([]);
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [showDiscontinuedCars, setShowDiscontinuedCars] = useState(false);
  const [showComingSoonCars, setShowComingSoonCars] = useState(false);

  const [sortOption, setSortOption] = useState<SortOption>({
    field: "popularity",
    direction: "asc",
  });

  const { isCompareMode, toggleCompareMode, selectedCars, isCompareModalOpen } = useCompare();
  const homeTrack = useHomeTrack();

  // Brands drawer for mobile
  const {
    isOpen: isBrandsOpen,
    onOpen: onBrandsOpen,
    onClose: onBrandsClose,
  } = useDisclosure();

  const buttonSize = useBreakpointValue({ base: "sm", md: "sm" });
  const clearButtonText = useBreakpointValue({
    base: "Clear All",
    md: "Clear All",
  });

  // Colors
  const btnBg = useColorModeValue("white", "gray.700");
  const btnBorder = useColorModeValue("rgba(22, 163, 74, 0.25)", "rgba(22, 163, 74, 0.4)");
  const textColor = useColorModeValue("gray.700", "gray.200");
  const hoverBg = useColorModeValue("rgba(22, 163, 74, 0.06)", "rgba(22, 163, 74, 0.15)");
  const drawerBg = useColorModeValue("white", "gray.800");
  const heroBgOpacity = useColorModeValue(0.04, 0.06);

  const handleMobileSelectMake = (make: CatalogMakeSummary | null) => {
    selectMake(make);
    onBrandsClose();
  };

  const handleSortChange = (option: SortOption) => {
    setSortOption(option);
    filterUsed("sort", `${option.field}_${option.direction}`);
  };

  const [searchTerm, setSearchTerm] = useState("");

  const handleSearch = (text: string) => {
    setSearchTerm(text);
  };

  // What the grid / table show (same filters, same cached query), for result counts.
  const results = useHomeCars(market, selectedMake, selectedFeatures, searchTerm, showDiscontinuedCars, showComingSoonCars);
  const resultCount = results.isLoading ? null : results.data.length;
  useHomeViewReady(!results.isLoading);

  // filter_used goes out once the filter has applied, with the number of cars shown.
  const pendingFilter = useRef<{ filter: string; value: string | number | boolean | null; extra?: Record<string, unknown> } | null>(null);
  const filterUsed = (filter: string, value: string | number | boolean | null, extra?: Record<string, unknown>) => {
    pendingFilter.current = { filter, value, extra };
  };
  useEffect(() => {
    const p = pendingFilter.current;
    if (!p || resultCount === null) return;
    pendingFilter.current = null;
    homeTrack.filter(p.filter, p.value, resultCount, p.extra);
  });

  const reportSearch = useHomeSearchTracking();
  useEffect(() => {
    if (resultCount !== null) reportSearch(searchTerm, resultCount);
  }, [searchTerm, resultCount, reportSearch]);

  // home_compare_used: cars added / removed while compare mode is on, and opening the table.
  const prevCompare = useRef({ count: selectedCars.length, open: isCompareModalOpen });
  useEffect(() => {
    const prev = prevCompare.current;
    prevCompare.current = { count: selectedCars.length, open: isCompareModalOpen };
    if (isCompareMode && selectedCars.length > prev.count) homeTrack.compare("add", selectedCars.length);
    else if (isCompareMode && selectedCars.length < prev.count) homeTrack.compare("remove", selectedCars.length);
    if (isCompareModalOpen && !prev.open) homeTrack.compare("open", selectedCars.length);
  }, [selectedCars.length, isCompareModalOpen, isCompareMode, homeTrack]);

  const openCard = (section: string) => (car: Car, position: number) =>
    homeTrack.cardClick({
      section,
      position,
      model_key: car.catalog?.key ?? null,
      target: "model",
      cta: "card",
    });

  const selectMake = (make: CatalogMakeSummary | null) => {
    setSelectedMake(make);
    filterUsed("make", make?.slug ?? "all");
  };
  const toggleDiscontinued = (show: boolean) => {
    setShowDiscontinuedCars(show);
    filterUsed("show_discontinued", show);
  };
  const toggleComingSoon = (show: boolean) => {
    setShowComingSoonCars(show);
    filterUsed("show_coming_soon", show);
  };

  const handleToggleFeature = (
    featureName: string,
    bucketName: string,
    carIds: number[]
  ) => {
    const exists = selectedFeatures.some((f) => f.featureName === featureName && f.bucketName === bucketName);
    if (exists) {
      filterUsed(featureName, bucketName, { action: "remove", feature: featureName, bucket: bucketName });
      setSelectedFeatures((prev) =>
        prev.filter((f) => !(f.featureName === featureName && f.bucketName === bucketName))
      );
      return;
    }
    if (selectedFeatures.length >= 6) return;
    filterUsed(featureName, bucketName, {
      action: "add",
      feature: featureName,
      bucket: bucketName,
      matching_cars: carIds.length,
    });
    setSelectedFeatures((prev) => [...prev, { featureName, bucketName, carIds }]);
  };

  const handleRemoveFeature = (featureName: string, bucketName: string) => {
    filterUsed(featureName, bucketName, { action: "remove", feature: featureName, bucket: bucketName });
    setSelectedFeatures((prev) =>
      prev.filter(
        (f) => !(f.featureName === featureName && f.bucketName === bucketName)
      )
    );
  };

  // Shared button style
  const toolbarBtnStyle = {
    size: buttonSize,
    bg: btnBg,
    color: textColor,
    border: "1px solid",
    borderColor: btnBorder,
    borderRadius: "10px",
    fontWeight: "500" as const,
    _hover: { borderColor: "green.400", bg: hoverBg },
    _active: { borderColor: "green.500" },
  };

  return (
    <Box minH="100vh" position="relative" overflow="hidden">
      {/* Subtle hero EV background image */}
      <Box
        position="fixed"
        top="50%"
        left="50%"
        width="120%"
        height="120%"
        transform="translate(-50%, -50%)"
        pointerEvents="none"
        zIndex={0}
        opacity={heroBgOpacity}
      >
        <Image
          src="/pub_assets/hero-ev.png"
          alt=""
          width="100%"
          height="100%"
          objectFit="contain"
          objectPosition="center"
        />
      </Box>

      <Box position="relative" zIndex={1}>
        <NewsTicker />

        <Grid
          templateAreas={{
            base: `"main"`,
            lg: `"aside main"`,
          }}
          templateColumns={{
            base: "1fr",
            lg: "200px 1fr",
          }}
          maxW="1600px"
          mx="auto"
          pt={2}
        >
          <Show above="lg">
            <GridItem
              area="aside"
              px={4}
              pt={2}
              maxHeight="calc(100vh - 60px)"
              overflowY="auto"
              position="sticky"
              top="60px"
              css={{
                "&::-webkit-scrollbar": { width: "4px" },
                "&::-webkit-scrollbar-thumb": {
                  background: "rgba(0,0,0,0.1)",
                  borderRadius: "4px",
                },
              }}
            >
              <ManufacturerList
                selectedMake={selectedMake}
                onSelectMake={selectMake}
                showDarkModeToggle={true}
                showDiscontinuedCars={showDiscontinuedCars}
                onToggleDiscontinuedCars={toggleDiscontinued}
                showComingSoonCars={showComingSoonCars}
                onToggleComingSoonCars={toggleComingSoon}
              />
            </GridItem>
          </Show>

          <GridItem area="main" minW={0}>
            {/* Value proposition — matches the prerendered h1 bots see */}
            <Box mx={{ base: 4, md: 10 }} mt={5} mb={1}>
              <Heading as="h1" size="md" letterSpacing="-0.01em">
                Every electric vehicle, compared
              </Heading>
              <Text fontSize="sm" color={textColor} opacity={0.75} mt={0.5}>
                Specs, range, and prices for every EV on the market — side by side.
              </Text>
            </Box>

            {/* Featured slot (desktop) — Top Picks / sellable sponsor placement */}
            <Box display={{ base: "none", md: "block" }} mt={4}>
              <FeaturedRow market={market} onCardOpen={openCard("top_picks")} />
            </Box>

            {/* Search (moved here from the NavBar centre) */}
            <Box mx={{ base: 4, md: 10 }} mt={4} maxW="600px" role="search">
              <SearchInput onSearch={handleSearch} />
            </Box>

            {/* Toolbar — no background card */}
            <HStack
              spacing={2}
              flexWrap="wrap"
              mx={{ base: 4, md: 10 }}
              mb={5}
              mt={3}
            >
              {/* Brands button - mobile only */}
              <Hide above="lg">
                <Button
                  {...toolbarBtnStyle}
                  bg={selectedMake ? "green.500" : btnBg}
                  color={selectedMake ? "white" : textColor}
                  borderColor={selectedMake ? "green.500" : btnBorder}
                  onClick={onBrandsOpen}
                  _hover={{
                    bg: selectedMake ? "green.600" : hoverBg,
                    borderColor: "green.400",
                  }}
                >
                  {selectedMake ? selectedMake.name : "Brands"}
                  {selectedMake && (
                    <Badge ml={2} colorScheme="whiteAlpha" fontSize="xs">
                      1
                    </Badge>
                  )}
                </Button>
              </Hide>

              {/* Order By only in cards view */}
              {viewMode === "cards" && (
                <SortSelector onSortChange={handleSortChange} />
              )}

              {/* Feature Filter + Compare in both views */}
              {/* Market: prices and ranges are shown as published there, never converted */}
              <Select
                size="sm"
                w="auto"
                value={market}
                onChange={(e) => {
                  setMarket(e.target.value);
                  setSelectedFeatures([]);
                  filterUsed("market", e.target.value || "all", { action: "market", market: e.target.value || "all" });
                }}
                aria-label="Market"
                bg={btnBg}
                color={textColor}
                borderColor={btnBorder}
                borderRadius="10px"
                fontWeight="500"
                _hover={{ borderColor: "green.400" }}
              >
                {HOME_MARKETS.map((m) => (
                  <option key={m.value || "all"} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>

              <FeatureSelector
                market={market}
                selectedFeatures={selectedFeatures}
                onToggleFeature={handleToggleFeature}
              />

              {selectedFeatures.length > 0 && (
                <Button
                  size={buttonSize}
                  onClick={() => {
                  setSelectedFeatures([]);
                  filterUsed("clear", null);
                }}
                  bg="transparent"
                  color="orange.500"
                  border="1px solid"
                  borderColor="orange.200"
                  borderRadius="10px"
                  fontWeight="500"
                  fontSize="sm"
                  _hover={{ bg: "orange.50", borderColor: "orange.300" }}
                >
                  {clearButtonText}
                </Button>
              )}

              <Button
                {...toolbarBtnStyle}
                onClick={() => {
                  track("compare_mode_toggled", { enabled: !isCompareMode, view: "lineup" });
                  toggleCompareMode();
                }}
                bg={isCompareMode ? "green.500" : btnBg}
                color={isCompareMode ? "white" : textColor}
                borderColor={isCompareMode ? "green.500" : btnBorder}
                _hover={{
                  bg: isCompareMode ? "green.600" : hoverBg,
                  borderColor: "green.400",
                }}
              >
                {isCompareMode ? "Exit Compare" : "Compare"}
              </Button>

              {/* View toggle */}
              <Button
                {...toolbarBtnStyle}
                onClick={() =>
                  setViewMode(viewMode === "cards" ? "table" : "cards")
                }
                leftIcon={viewMode === "cards" ? <FaThList /> : <FaTh />}
              >
                {viewMode === "cards" ? "List" : "Cards"}
              </Button>

              {/* Brand page link — shown when a brand is selected (desktop) */}
              <Show above="lg">
                {selectedMake && (
                  <Box ml="auto">
                    <HomeCardLink
                      to={selectedMake.path}
                      section="brand_link"
                      target="make"
                      style={{ textDecoration: "none" }}
                    >
                      <HStack
                        spacing={2}
                        px={3}
                        py={1}
                        borderRadius="10px"
                        border="1px solid"
                        borderColor={btnBorder}
                        bg={btnBg}
                        _hover={{ borderColor: "green.400", bg: hoverBg }}
                        transition="all 0.2s"
                        cursor="pointer"
                      >
                        <MakeLogo name={selectedMake.name} url={selectedMake.logo_url} size="20px" />
                        <Text fontSize="sm" fontWeight="500" color="#16a34a">
                          {selectedMake.name}
                        </Text>
                      </HStack>
                    </HomeCardLink>
                  </Box>
                )}
              </Show>
            </HStack>

            {/* Active filter tags */}
            {selectedFeatures.length > 0 && (
              <Wrap mx={{ base: 4, md: 10 }} mb={3} spacing={2}>
                {selectedFeatures.map((f) => (
                  <WrapItem key={`${f.featureName}-${f.bucketName}`}>
                    <Tag
                      size="sm"
                      borderRadius="full"
                      variant="subtle"
                      colorScheme="green"
                      px={3}
                      py={1}
                    >
                      <TagLabel fontSize="xs">
                        {formatBucketLabel(f.featureName, f.bucketName)}
                      </TagLabel>
                      <TagCloseButton
                        onClick={() => handleRemoveFeature(f.featureName, f.bucketName)}
                      />
                    </Tag>
                  </WrapItem>
                ))}
              </Wrap>
            )}

            {viewMode === "cards" ? (
              <CarGrid
                market={market}
                selectedFeatures={selectedFeatures}
                selectedMake={selectedMake}
                sortOption={sortOption}
                searchTerm={searchTerm}
                showDiscontinuedCars={showDiscontinuedCars}
                showComingSoonCars={showComingSoonCars}
                onCardOpen={openCard("grid")}
              />
            ) : (
              <CarTable
                market={market}
                selectedFeatures={selectedFeatures}
                selectedMake={selectedMake}
                searchTerm={searchTerm}
                showDiscontinuedCars={showDiscontinuedCars}
                showComingSoonCars={showComingSoonCars}
                onRowOpen={openCard("table")}
                onSortChange={(v) => filterUsed("table_sort", v)}
              />
            )}
          </GridItem>
        </Grid>
      </Box>

      <CompareBar />
      <ComparisonModal />

      {/* Mobile brands drawer */}
      <Drawer isOpen={isBrandsOpen} placement="left" onClose={onBrandsClose}>
        <DrawerOverlay bg="blackAlpha.300" />
        <DrawerContent bg={drawerBg}>
          <DrawerCloseButton />
          <DrawerHeader borderBottomWidth="1px">
            <Heading size="md" color="#16a34a">
              Brands
            </Heading>
            <Text fontSize="sm" color="gray.500" mt={1}>
              Tap a brand to filter
            </Text>
          </DrawerHeader>
          <DrawerBody>
            <ManufacturerList
              selectedMake={selectedMake}
              onSelectMake={handleMobileSelectMake}
              showDarkModeToggle={true}
              showDiscontinuedCars={showDiscontinuedCars}
              onToggleDiscontinuedCars={toggleDiscontinued}
              showComingSoonCars={showComingSoonCars}
              onToggleComingSoonCars={toggleComingSoon}
            />
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </Box>
  );
}

export default LineupView;
