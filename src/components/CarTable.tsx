import {
  Box,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Text,
  Flex,
  Icon,
  useColorModeValue,
  Skeleton,
} from "@chakra-ui/react";
import { FaSadTear, FaSortUp, FaSortDown, FaSort } from "react-icons/fa";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Car, SelectedFeature } from "../hooks/useCars";
import useHomeCars from "../hooks/useHomeCars";
import { CatalogMakeSummary } from "../types/catalog";
import { formatMoney, formatRangeFigure, formatYears, modelDisplayName, num } from "../utils/catalogFormat";
import StatusBadge from "./catalog/StatusBadge";

interface Props {
  market: string;
  selectedMake: CatalogMakeSummary | null;
  selectedFeatures: SelectedFeature[];
  searchTerm: string;
  showDiscontinuedCars?: boolean;
  showComingSoonCars?: boolean;
  /** a row's link was followed; `position` is 1-based in the sorted table */
  onRowOpen?: (car: Car, position: number) => void;
  /** a column header changed the sort ("{field}_{asc|desc}") */
  onSortChange?: (value: string) => void;
}

type SortField =
  | "name"
  | "current_price"
  | "epa_range"
  | "acceleration_0_60"
  | "trim_first_released";

type SortDir = "asc" | "desc";

const CarTable = ({
  market,
  selectedMake,
  selectedFeatures,
  searchTerm,
  showDiscontinuedCars,
  showComingSoonCars,
  onRowOpen,
  onSortChange,
}: Props) => {
  const { data, error, isLoading } = useHomeCars(
    market,
    selectedMake,
    selectedFeatures,
    searchTerm,
    showDiscontinuedCars,
    showComingSoonCars
  );

  const [sortField, setSortField] = useState<SortField>("current_price");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const tableBg = useColorModeValue(
    "rgba(255, 255, 255, 0.75)",
    "rgba(45, 55, 72, 0.8)"
  );
  const borderColor = useColorModeValue(
    "rgba(22, 163, 74, 0.12)",
    "rgba(22, 163, 74, 0.25)"
  );
  const headerBg = useColorModeValue(
    "rgba(22, 163, 74, 0.04)",
    "rgba(22, 163, 74, 0.1)"
  );
  const rowHoverBg = useColorModeValue(
    "rgba(22, 163, 74, 0.04)",
    "rgba(22, 163, 74, 0.08)"
  );
  const textColor = useColorModeValue("gray.800", "gray.100");
  const subTextColor = useColorModeValue("gray.500", "gray.400");
  const linkColor = useColorModeValue("#16a34a", "#4ec77f");

  const handleSort = (field: SortField) => {
    const dir: SortDir = sortField === field ? (sortDir === "asc" ? "desc" : "asc") : field === "name" ? "asc" : "desc";
    setSortField(field);
    setSortDir(dir);
    onSortChange?.(`${field}_${dir}`);
  };

  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return FaSort;
    return sortDir === "asc" ? FaSortUp : FaSortDown;
  };

  const sortedData = (() => {
    if (!data || data.length === 0) return [];
    return [...data].sort((a, b) => {
      const mult = sortDir === "asc" ? 1 : -1;

      if (sortField === "name") {
        const nameA = `${a.make_name} ${a.model}`;
        const nameB = `${b.make_name} ${b.model}`;
        return nameA.localeCompare(nameB) * mult;
      }

      if (sortField === "trim_first_released") {
        const dateA = a.trim_first_released || "";
        const dateB = b.trim_first_released || "";
        return dateA.localeCompare(dateB) * mult;
      }

      const valA = (a[sortField] as number) || 0;
      const valB = (b[sortField] as number) || 0;
      // Missing figures always go last
      if (!valA !== !valB) return valA ? -1 : 1;
      return (valA - valB) * mult;
    });
  })();

  if (isLoading) {
    return (
      <Box mx={{ base: 4, md: 10 }} mb={4}>
        {[...Array(8)].map((_, i) => (
          <Skeleton key={i} height="40px" mb={2} borderRadius="8px" />
        ))}
      </Box>
    );
  }

  if (error) return <Text mx={4}>{error}</Text>;

  if (sortedData.length === 0) {
    return (
      <Flex textAlign="center" fontWeight="bold" fontSize="lg" m={4} w="100%">
        <Text>No cars match the current filters.</Text>
        <Icon as={FaSadTear} color="gray.400" ml={2} />
      </Flex>
    );
  }

  const SortHeader = ({
    field,
    children,
    isNumeric,
  }: {
    field: SortField;
    children: React.ReactNode;
    isNumeric?: boolean;
  }) => (
    <Th
      cursor="pointer"
      onClick={() => handleSort(field)}
      _hover={{ color: "#16a34a" }}
      transition="color 0.2s"
      isNumeric={isNumeric}
      fontSize="xs"
      color={sortField === field ? "#16a34a" : subTextColor}
      fontWeight={sortField === field ? "700" : "600"}
      borderColor={borderColor}
      whiteSpace="nowrap"
    >
      <Flex
        align="center"
        justify={isNumeric ? "flex-end" : "flex-start"}
        gap={1}
      >
        {children}
        <Icon
          as={getSortIcon(field)}
          boxSize={3}
          opacity={sortField === field ? 1 : 0.3}
        />
      </Flex>
    </Th>
  );

  return (
    <Box
      mx={{ base: 2, md: 10 }}
      mb={4}
      bg={tableBg}
      backdropFilter="blur(16px)"
      borderRadius="16px"
      border="1px solid"
      borderColor={borderColor}
      boxShadow="0 2px 12px rgba(0, 0, 0, 0.04)"
      overflow="auto"
      css={{
        WebkitOverflowScrolling: "touch",
        "@media (hover: hover) and (pointer: fine)": {
          maxHeight: "calc(100vh - 200px)",
        },
        "&::-webkit-scrollbar": { height: "6px", width: "6px" },
        "&::-webkit-scrollbar-thumb": {
          background: "rgba(0,0,0,0.15)",
          borderRadius: "4px",
        },
      }}
    >
        <Table size="sm" minW="900px">
          <Thead position="sticky" top={0} zIndex={1}>
            <Tr bg={headerBg}>
              <SortHeader field="name">Name</SortHeader>
              <SortHeader field="current_price" isNumeric>
                Price
              </SortHeader>
              <SortHeader field="epa_range" isNumeric>
                Range
              </SortHeader>
              <SortHeader field="acceleration_0_60" isNumeric>
                0-60
              </SortHeader>
              <SortHeader field="trim_first_released">Years</SortHeader>
              <Th fontSize="xs" color={subTextColor} borderColor={borderColor}>
                Status
              </Th>
            </Tr>
          </Thead>
          <Tbody>
            {sortedData.map((car, i) => {
              const m = car.catalog;
              return (
                <Tr key={car.make_model_slug} _hover={{ bg: rowHoverBg }} transition="background 0.15s">
                  <Td borderColor={borderColor}>
                    <Link
                      to={m?.path ?? `/model_detail/${car.make_model_slug}`}
                      onClick={onRowOpen ? () => onRowOpen(car, i + 1) : undefined}
                    >
                      <Text color={linkColor} fontWeight="600" fontSize="sm" _hover={{ textDecoration: "underline" }}>
                        {modelDisplayName(car.make_name, car.model)}
                      </Text>
                    </Link>
                  </Td>
                  <Td isNumeric borderColor={borderColor}>
                    <Text fontSize="sm" fontWeight="500" color={textColor}>
                      {formatMoney(m?.from_price?.value, m?.from_price?.currency) ?? "—"}
                    </Text>
                  </Td>
                  <Td isNumeric borderColor={borderColor}>
                    <Text fontSize="sm" color={textColor} whiteSpace="nowrap">
                      {formatRangeFigure(m?.max_range) ?? "—"}
                    </Text>
                  </Td>
                  <Td isNumeric borderColor={borderColor}>
                    <Text fontSize="sm" color={textColor}>
                      {m?.quickest_0_60?.value ? `${num(m.quickest_0_60.value, 2)}s` : "—"}
                    </Text>
                  </Td>
                  <Td borderColor={borderColor}>
                    <Text fontSize="sm" color={subTextColor} whiteSpace="nowrap">
                      {formatYears(m?.years, m?.status) ?? "—"}
                    </Text>
                  </Td>
                  <Td borderColor={borderColor}>
                    <StatusBadge status={m?.market_status ?? m?.status} />
                  </Td>
                </Tr>
              );
            })}
          </Tbody>
        </Table>
    </Box>
  );
};

export default CarTable;
